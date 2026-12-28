/**
 * An auction ends with a private sale to its winner, in Q-Shop's format, so
 * either app can finish what the other started.
 *
 * Core sells a name to whoever buys it first: SELL_NAME names no buyer.
 * Listed for the winner, the name would stay on open sale at the winning bid
 * until they come back. Instead, the seller signs the SELL_NAME without
 * sending it (api/signedSale.ts) and publishes it encrypted to the winner
 * and themselves. The winner's app sends it when they are ready, waits for
 * the next block, then asks Hub to buy it. Listing it publicly at the
 * winning bid stays the other way.
 *
 * - DOCUMENT_PRIVATE `q-store-namesale-<auction uid>` under the name for
 *   auction (only its owner can publish there), encrypted to the seller and
 *   the winner: JSON `{v: 1, name, auction, amount, buyer, buyerAddress,
 *   seller, sale, until, created}`, `sale` the signed SELL_NAME in base58.
 *   Metadata `title: "Name sale"`, `description: "namesale:<uid>;to:<winner,
 *   URI-encoded>;b:<amount>;u:<until>"`, so one search tells both sides
 *   where it stands.
 * - In the same publish, a Q-Mail to the winner (MAIL_PRIVATE under the
 *   seller's name, in Q-Mail's own identifier and JSON).
 * - Core takes a signed transaction into a block within 24 hours of its time
 *   or never, so the winner has until 10 minutes before that (`until`). Then
 *   the seller signs again (over the same identifier) or lists it publicly.
 */
import type { Bid } from '../utils/auctionRules';
import { amountString, roundQort } from '../utils/auctionRules';
import { base58Decode } from '../utils/base58';
import { hubMessage, isHubDecline } from '../utils/hubErrors';
import { base64ToJson, jsonToBase64 } from '../utils/json64';
import {
  decodeSellName,
  toAtomic,
  TX_EXPIRY_MS,
  type SellNameTx,
} from '../utils/sellNameTx';
import {
  auctionKey,
  isDeletedRow,
  randomUid,
  type NameAuction,
  type QdnRow,
} from './auctions';
import { fetchNameState } from './names';
import {
  accountOf,
  listSignedSale,
  signSellName,
  type Buyer,
  type ListFailure,
  type ListStep,
} from './signedSale';

export const NAME_SALE_BASE = 'q-store-namesale';
export const NAME_SALE_SERVICE = 'DOCUMENT_PRIVATE';
export const NAME_SALE_TITLE = 'Name sale';
/** The winner starts by this long before Core's 24 hours run out, so the sale is in a block in time. */
export const SALE_MARGIN_MS = 10 * 60_000;

export function nameSaleIdentifier(uid: string): string {
  return `${NAME_SALE_BASE}-${uid}`;
}

/** The encrypted document. */
export interface NameSaleDoc {
  v: 1;
  /** The name for sale. */
  name: string;
  /** The auction's uid. */
  auction: string;
  /** The winning bid, in QORT. */
  amount: number;
  /** The winner's name and address. */
  buyer: string;
  buyerAddress: string;
  /** The seller's address. */
  seller: string;
  /** The signed SELL_NAME, base58. */
  sale: string;
  /** The winner sends it before then (ms). */
  until: number;
  created: number;
}

/** What the sale's search row says, without decrypting it. */
export interface NameSaleNote {
  /** The winner it was signed for. */
  to: string;
  amount: number;
  until: number;
}

export function nameSaleDescription(
  doc: Pick<NameSaleDoc, 'auction' | 'buyer' | 'amount' | 'until'>
): string {
  return `namesale:${doc.auction};to:${encodeURIComponent(doc.buyer)};b:${amountString(doc.amount)};u:${doc.until}`;
}

const NOTE =
  /^namesale:([A-Za-z0-9]{6,16});to:(\S{1,200});b:(\d{1,9}(?:\.\d{1,8})?);u:(\d{1,15})$/;

/** The sale's row for this auction, or null when the row isn't one. */
export function nameSaleFromRow(
  row: QdnRow,
  auction: Pick<NameAuction, 'name' | 'uid'>
): NameSaleNote | null {
  if (
    !row ||
    row.name !== auction.name ||
    row.identifier !== nameSaleIdentifier(auction.uid) ||
    isDeletedRow(row)
  )
    return null;
  const match = NOTE.exec(row.metadata?.description?.trim() ?? '');
  if (!match || match[1] !== auction.uid) return null;
  let to: string;
  try {
    to = decodeURIComponent(match[2]);
  } catch {
    return null;
  }
  return { to, amount: Number(match[3]), until: Number(match[4]) };
}

/** Sales this session signed, by auction, until the search lists them. */
const signedHere = new Map<string, NameSaleNote>();

export function resetAuctionSaleCaches(): void {
  signedHere.clear();
}

/** The auction's signed sale as its search row says, or null when there is none. */
export async function fetchNameSale(
  auction: Pick<NameAuction, 'name' | 'uid'>
): Promise<NameSaleNote | null> {
  const params = new URLSearchParams({
    mode: 'ALL',
    service: NAME_SALE_SERVICE,
    name: auction.name,
    identifier: nameSaleIdentifier(auction.uid),
    prefix: 'true',
    exactmatchnames: 'true',
    includemetadata: 'true',
    limit: '20',
  });
  const res = await fetch(`/arbitrary/resources/search?${params}`);
  if (!res.ok) throw new Error(`resources/search failed: ${res.status}`);
  const rows: unknown = await res.json();
  let found: NameSaleNote | null = null;
  for (const row of Array.isArray(rows) ? (rows as QdnRow[]) : []) {
    found = nameSaleFromRow(row, auction);
    if (found) break;
  }
  const key = auctionKey(auction);
  const here = signedHere.get(key);
  if (here && (!found || found.until < here.until)) return here;
  if (here) signedHere.delete(key);
  return found;
}

/** Whether the note is a sale the winner can still send: theirs, at their bid, in time. */
export function isLiveSale(
  note: NameSaleNote | null,
  winner: Pick<Bid, 'bidder' | 'amount'>,
  now: number
): boolean {
  return (
    !!note &&
    note.to === winner.bidder &&
    toAtomic(note.amount) === toAtomic(winner.amount) &&
    note.until > now
  );
}

/** The identifier Q-Mail gives a mail to `recipient`. */
export function mailIdentifier(
  recipient: string,
  recipientAddress: string,
  uid: string
): string {
  return `qortal_qmail_${recipient.slice(0, 20)}_${recipientAddress.slice(-6)}_mail_${uid}`;
}

/** Where the winner buys it in Names: the market, opened at the name. */
export function marketLink(name: string): string {
  return `qortal://APP/Names/market?name=${encodeURIComponent(name)}`;
}

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** The winner's Q-Mail: what they won, until when, and where to buy it. */
export function nameSaleMailHtml(doc: NameSaleDoc, sellerName: string): string {
  const name = escapeHtml(doc.name);
  return `<div style="text-align: left; line-height: 1.5;">
    <p style="margin: 0 0 12px;">You won the auction of <strong>${name}</strong> at ${escapeHtml(amountString(doc.amount))} QORT.</p>
    <p style="margin: 0 0 12px;">${escapeHtml(sellerName)} has signed the sale over to you. Buy it by ${escapeHtml(new Date(doc.until).toUTCString())} in Names (Names for sale) or in Q-Shop:</p>
    <p style="margin: 0 0 12px;">${escapeHtml(marketLink(doc.name))}</p>
    <p style="margin: 28px 0 0; padding-top: 12px; border-top: 1px solid rgba(128, 128, 128, 0.35); font-size: 13px; opacity: 0.75;">
      Sent by Names when the seller signed the sale. It goes on sale only when you buy it, for the minute that takes; after the time above the seller has to sign it again.
    </p>
  </div>`;
}

/** The one encrypted publish: the sale under the name for auction, and the winner's mail under the seller's name. */
export function nameSalePublish(args: {
  doc: NameSaleDoc;
  sellerName: string;
  sellerPublicKey: string;
  buyerPublicKey: string;
  mailUid: string;
  now: number;
}) {
  const { doc } = args;
  const mail = {
    title: `${doc.name} for ${doc.buyer}`,
    subject: `${doc.name} is ready for you to buy`.slice(0, 120),
    createdAt: args.now,
    version: 1,
    attachments: [],
    textContent: '',
    htmlContent: nameSaleMailHtml(doc, args.sellerName),
    generalData: { thread: [] },
    recipient: doc.buyer,
  };
  return {
    action: 'PUBLISH_MULTIPLE_QDN_RESOURCES',
    resources: [
      {
        action: 'PUBLISH_QDN_RESOURCE',
        name: doc.name,
        service: NAME_SALE_SERVICE,
        identifier: nameSaleIdentifier(doc.auction),
        data64: jsonToBase64(doc),
        title: NAME_SALE_TITLE,
        description: nameSaleDescription(doc),
      },
      {
        action: 'PUBLISH_QDN_RESOURCE',
        name: args.sellerName,
        service: 'MAIL_PRIVATE',
        identifier: mailIdentifier(doc.buyer, doc.buyerAddress, args.mailUid),
        data64: jsonToBase64(mail),
      },
    ],
    encrypt: true,
    publicKeys: [args.sellerPublicKey, args.buyerPublicKey],
  };
}

// ------------------------------------------------------------ the seller

export type HandOverResult =
  | { kind: 'sent'; until: number }
  | { kind: 'declined' }
  | {
      kind: 'failed';
      /** winner: their account can't be found; own: the winning bid is the seller's. */
      reason: 'winner' | 'own' | 'prepare' | 'sign' | 'publish';
      message?: string;
    };

/**
 * The seller signs the sale at the winning bid and publishes it for the
 * winner, with a Q-Mail. The winner's account is looked up first, so
 * nothing is signed for an account that can't be found.
 */
export async function signSaleFor(args: {
  auction: NameAuction;
  winner: Bid;
  seller: { address: string; publicKey: string; name: string | null };
  now?: () => number;
}): Promise<HandOverResult> {
  const { auction, winner, seller } = args;
  let buyer: { address: string; publicKey: string };
  try {
    const state = await fetchNameState(winner.bidder);
    const account = state?.owner ? await accountOf(state.owner) : null;
    if (!state || !account?.publicKey)
      return { kind: 'failed', reason: 'winner' };
    buyer = { address: state.owner, publicKey: account.publicKey };
  } catch {
    return { kind: 'failed', reason: 'winner' };
  }
  if (buyer.address === seller.address)
    return { kind: 'failed', reason: 'own' };

  const signing = await signSellName({
    name: auction.name,
    amount: winner.amount,
    seller: { address: seller.address, publicKey: seller.publicKey },
    now: args.now,
  });
  if (signing.kind === 'failed') {
    if (signing.step === 'sign' && isHubDecline(signing.message))
      return { kind: 'declined' };
    return { kind: 'failed', reason: signing.step, message: signing.message };
  }
  const until = signing.created + TX_EXPIRY_MS - SALE_MARGIN_MS;
  const doc: NameSaleDoc = {
    v: 1,
    name: auction.name,
    auction: auction.uid,
    amount: roundQort(winner.amount),
    buyer: winner.bidder,
    buyerAddress: buyer.address,
    seller: seller.address,
    sale: signing.signed,
    until,
    created: signing.created,
  };
  try {
    await qortalRequest(
      nameSalePublish({
        doc,
        sellerName: seller.name ?? auction.name,
        sellerPublicKey: seller.publicKey,
        buyerPublicKey: buyer.publicKey,
        mailUid: randomUid(8),
        now: signing.created,
      }) as unknown as Parameters<typeof qortalRequest>[0]
    );
  } catch (error) {
    if (isHubDecline(error)) return { kind: 'declined' };
    return { kind: 'failed', reason: 'publish', message: hubMessage(error) };
  }
  signedHere.set(auctionKey(auction), {
    to: doc.buyer,
    amount: doc.amount,
    until,
  });
  return { kind: 'sent', until };
}

// ------------------------------------------------------------ the winner

/** Fetches and decrypts the sale (only the seller and the winner can). */
export async function readNameSale(
  auction: Pick<NameAuction, 'name' | 'uid'>
): Promise<unknown> {
  const data: unknown = await qortalRequest({
    action: 'FETCH_QDN_RESOURCE',
    name: auction.name,
    service: NAME_SALE_SERVICE,
    identifier: nameSaleIdentifier(auction.uid),
    encoding: 'base64',
  } as unknown as Parameters<typeof qortalRequest>[0]);
  if (typeof data !== 'string' || !data) throw new Error('No sale');
  const decrypted: unknown = await qortalRequest({
    action: 'DECRYPT_DATA',
    encryptedData: data,
  });
  if (typeof decrypted !== 'string' || !decrypted)
    throw new Error('Not decrypted');
  return base64ToJson(decrypted);
}

/** What's wrong with a signed sale for the winner. */
export type SaleProblem =
  | 'not_this'
  | 'someone_else'
  | 'unreadable'
  | 'other_name'
  | 'other_amount'
  | 'expired';

/**
 * What's wrong with the sale for this winner, or the sale when it's right:
 * the auction's name at exactly their bid, signed, made for them, still in
 * time. Who signed it is checked against the chain when it is sent.
 */
export function saleProblem(
  doc: unknown,
  auction: Pick<NameAuction, 'name' | 'uid'>,
  winner: Pick<Bid, 'bidder' | 'amount'>,
  now: number
): { problem: SaleProblem } | { tx: SellNameTx; doc: NameSaleDoc } {
  const d = doc as Partial<NameSaleDoc> | null;
  if (
    !d ||
    d.v !== 1 ||
    d.name !== auction.name ||
    d.auction !== auction.uid ||
    typeof d.sale !== 'string'
  )
    return { problem: 'not_this' };
  if (d.buyer !== winner.bidder) return { problem: 'someone_else' };
  const bytes = base58Decode(d.sale);
  const tx = bytes ? decodeSellName(bytes) : null;
  if (!tx || !tx.signature) return { problem: 'unreadable' };
  if (tx.name !== auction.name) return { problem: 'other_name' };
  if (tx.amount !== toAtomic(winner.amount)) return { problem: 'other_amount' };
  if (tx.timestamp + TX_EXPIRY_MS - SALE_MARGIN_MS <= now)
    return { problem: 'expired' };
  return { tx, doc: d as NameSaleDoc };
}

export type SaleStep = 'reading' | ListStep;

export type WinnerFailure = ListFailure | SaleProblem | 'read';

export type WinnerResult =
  | { kind: 'listed' }
  | { kind: 'failed'; reason: WinnerFailure; detail?: string }
  | { kind: 'stopped' };

/**
 * The winner's side up to the purchase: read the sale and check it, then
 * (api/signedSale.ts) check the name and both balances, send the seller's
 * signed sale and wait for its block. The caller then buys the name
 * through Hub, as the Buy button does.
 */
export async function listAuctionSale(args: {
  auction: NameAuction;
  winner: Bid;
  buyer: Buyer;
  onStep?: (step: SaleStep) => void;
  isAlive?: () => boolean;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<WinnerResult> {
  const { auction, winner } = args;
  const now = args.now ?? Date.now;
  args.onStep?.('reading');
  let doc: unknown;
  try {
    doc = await readNameSale(auction);
  } catch {
    return { kind: 'failed', reason: 'read' };
  }
  const checked = saleProblem(doc, auction, winner, now());
  if ('problem' in checked) return { kind: 'failed', reason: checked.problem };
  return listSignedSale({
    name: auction.name,
    seller: auction.owner,
    tx: checked.tx,
    signed: checked.doc.sale,
    until: checked.doc.until,
    buyer: args.buyer,
    onStep: args.onStep,
    isAlive: args.isAlive,
    now: args.now,
    sleep: args.sleep,
  });
}
