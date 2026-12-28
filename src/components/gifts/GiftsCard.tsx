import { Button, Typography } from '@mui/material';
import { styled } from '@mui/material/styles';
import { useAtomValue } from 'jotai';
import { dismissToast, showError, showLoading, showSuccess } from 'qapp-core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { payGiftBack } from '../../api/paybacks';
import type { GiftView } from '../../hooks/useGifts';
import { useSellerName } from '../../hooks/useSellerName';
import {
  isNamePendingTx,
  pendingTxsAtom,
  waitingTx,
} from '../../state/global/names';
import { formatDateTime, formatQort, shortAddress } from '../../utils/format';
import { fromAtomic } from '../../utils/sellNameTx';
import { NameAvatar } from '../names/NameAvatar';
import { AcceptGiftDialog } from './AcceptGiftDialog';
import { giftStateKey } from './giftState';
import { NameText } from '../names/NameText';
import { useSpokenName } from '../../hooks/useSpokenName';

const Card = styled('section')(({ theme }) => ({
  flexShrink: 0,
  backgroundColor: theme.palette.background.paper,
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  padding: theme.spacing(1.5, 2),
  display: 'flex',
  flexDirection: 'column',
  gap: theme.spacing(1),
}));

const Line = styled('li')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: theme.spacing(1.25),
  minHeight: 40,
}));

const Lines = styled('ul')({
  listStyle: 'none',
  margin: 0,
  padding: 0,
  display: 'flex',
  flexDirection: 'column',
});

function Party({ address, name }: { address: string; name?: string | null }) {
  const known = useSellerName(address) ?? name;
  return known ? <NameText name={known} /> : <>{shortAddress(address)}</>;
}

function GiftLine({
  view,
  incoming,
  onOpen,
  onPayBack,
  onCheck,
  busy,
  pending,
}: {
  view: GiftView;
  incoming: boolean;
  onOpen: () => void;
  onPayBack: () => void;
  /** Reads where the gifts stand again. */
  onCheck: () => void;
  /** Its price is being sent back, or it is being checked. */
  busy: boolean;
  /** A transaction from this session for the name waits for a block. */
  pending: boolean;
}) {
  const { t } = useTranslation(['core']);
  const spoken = useSpokenName();
  const cap = { postProcess: 'capitalizeFirstChar' };
  const { gift, status } = view;
  const name = gift.pkg.transferName;
  const price = formatQort(fromAtomic(gift.tx.amount));
  const party = incoming ? gift.pkg.transferor : gift.pkg.transferee;
  const partyName = incoming ? null : party.name;
  const state = giftStateKey(view);
  const meta = t(`core:gift.${incoming ? 'in' : 'out'}.${state}`, {
    price,
    until: formatDateTime(gift.until),
    ...cap,
  });

  let action = null;
  if (incoming && (status === 'open' || status === 'listed')) {
    action = (
      <Button
        size="small"
        variant="contained"
        disabled={pending}
        onClick={onOpen}
        aria-haspopup="dialog"
        aria-label={`${t(status === 'open' ? 'core:gift.accept_short' : 'core:actions.buy', cap)}: ${spoken(name)}`}
      >
        {t(
          status === 'open' ? 'core:gift.accept_short' : 'core:actions.buy',
          cap
        )}
      </Button>
    );
  } else if (view.payback === 'due') {
    action = (
      <Button
        size="small"
        variant="contained"
        disabled={busy}
        onClick={onPayBack}
      >
        {t('core:gift.pay_back', { price, ...cap })}
      </Button>
    );
  } else if (state === 'unchecked' || state === 'unknown') {
    action = (
      <Button size="small" variant="outlined" disabled={busy} onClick={onCheck}>
        {t('core:actions.check_again', cap)}
      </Button>
    );
  }

  return (
    <Line>
      <NameAvatar name={name} size={32} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <Typography
          variant="body2"
          sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}
        >
          {incoming ? (
            <>
              <NameText name={name} /> · {t('core:gift.from')}{' '}
              <Party address={party.address} />
            </>
          ) : (
            <>
              <NameText name={name} /> · {t('core:gift.to')}{' '}
              <Party address={party.address} name={partyName} />
            </>
          )}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {meta}
        </Typography>
      </div>
      {action}
    </Line>
  );
}

export interface GiftsCardProps {
  /** Gifts something can still happen to: the card's lines. */
  incoming: GiftView[];
  outgoing: GiftView[];
  /**
   * Gifts made to the account that are settled: none has a line, but the
   * dialog of one accepted here says what became of it.
   */
  pastIncoming?: GiftView[];
  /** Settled ones it made: a payment for one of them settles no other. */
  pastOutgoing?: GiftView[];
  /** The account's primary name is for sale: Core refuses its purchases. */
  primaryForSale: boolean;
  /** Reads the gifts again; resolves once they are read. */
  onChanged: () => Promise<void> | void;
}

/** Long enough to read why nothing is certain yet. */
const LONG_TOAST_MS = 15_000;

/** Names offered to the account, and names it offered, while something is left to do. */
export function GiftsCard({
  incoming,
  outgoing,
  pastIncoming = [],
  pastOutgoing = [],
  primaryForSale,
  onChanged,
}: GiftsCardProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  /** The gift whose dialog shows, as it stood when that was opened. */
  const [open, setOpen] = useState<GiftView | null>(null);
  /** The gift being paid back or checked. */
  const [busy, setBusy] = useState<string | null>(null);
  const pendingTxs = useAtomValue(pendingTxsAtom);
  // One missing from the lists keeps its dialog, as an accept may be under
  // way in it.
  const openView =
    open &&
    ([...incoming, ...pastIncoming].find(
      ({ gift }) =>
        gift.pkg.packageIdentifier === open.gift.pkg.packageIdentifier
    ) ??
      open);

  /** Runs one thing at a time for the gift, then reads the gifts again. */
  const run = async (view: GiftView, task: () => Promise<void>) => {
    setBusy(view.gift.pkg.packageIdentifier);
    try {
      await task();
      await onChanged();
    } finally {
      setBusy(null);
    }
  };

  const payBack = async ({ gift }: GiftView) => {
    const loadId = showLoading(t('core:gift.paying', cap));
    const made = [...outgoing, ...pastOutgoing].map((view) => view.gift);
    const outcome = await payGiftBack(gift, made);
    dismissToast(loadId);
    switch (outcome.kind) {
      case 'sent':
        showSuccess(t('core:gift.paid', cap));
        break;
      case 'already':
        showSuccess(t('core:gift.paid_already', cap));
        break;
      case 'unchecked':
        showError(t('core:gift.pay_unchecked', cap));
        break;
      case 'unanswered':
        showError(t('core:pending.no_answer', cap), LONG_TOAST_MS);
        break;
      case 'failed':
        showError(
          [t('core:gift.pay_failed', cap), outcome.message]
            .filter(Boolean)
            .join(': ')
        );
    }
  };

  const section = (views: GiftView[], incomingList: boolean) =>
    views.length === 0 ? null : (
      <>
        <Typography
          id={incomingList ? 'gifts-in' : 'gifts-out'}
          component="h3"
          sx={{ fontWeight: 600, fontSize: 13, color: 'text.secondary' }}
        >
          {t(incomingList ? 'core:gift.in_title' : 'core:gift.out_title', cap)}
        </Typography>
        <Lines aria-labelledby={incomingList ? 'gifts-in' : 'gifts-out'}>
          {views.map((view) => (
            <GiftLine
              key={view.gift.pkg.packageIdentifier}
              view={view}
              incoming={incomingList}
              onOpen={() => setOpen(view)}
              onPayBack={() => void run(view, () => payBack(view))}
              onCheck={() => void run(view, async () => {})}
              busy={busy === view.gift.pkg.packageIdentifier}
              pending={isNamePendingTx(view.gift.pkg.transferName, pendingTxs)}
            />
          ))}
        </Lines>
      </>
    );

  return (
    <>
      {incoming.length > 0 || outgoing.length > 0 ? (
        <Card aria-labelledby="gifts-title">
          <Typography
            id="gifts-title"
            component="h2"
            sx={{ fontWeight: 700, fontSize: 14 }}
          >
            {t('core:gift.title', cap)}
          </Typography>
          {section(incoming, true)}
          {section(outgoing, false)}
        </Card>
      ) : null}
      {/* Beside the card, so it stays the same one when the card goes. */}
      <AcceptGiftDialog
        view={openView}
        primaryForSale={primaryForSale}
        purchase={
          openView &&
          waitingTx('BUY_NAME', openView.gift.pkg.transferName, pendingTxs)
        }
        onClose={() => setOpen(null)}
        onChanged={onChanged}
      />
    </>
  );
}
