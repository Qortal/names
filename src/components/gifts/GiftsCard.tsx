import { Button, Typography } from '@mui/material';
import { styled } from '@mui/material/styles';
import { useAtomValue } from 'jotai';
import { dismissToast, showError, showLoading, showSuccess } from 'qapp-core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { notePaidBack } from '../../api/gifts';
import type { GiftView } from '../../hooks/useGifts';
import { useSellerName } from '../../hooks/useSellerName';
import { isNamePendingTx, pendingTxsAtom } from '../../state/global/names';
import { formatDateTime, formatQort, shortAddress } from '../../utils/format';
import { fromAtomic } from '../../utils/sellNameTx';
import { NameAvatar } from '../names/NameAvatar';
import { AcceptGiftDialog } from './AcceptGiftDialog';
import { giftPaidBack, giftStateKey } from './giftState';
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
  paying,
  pending,
}: {
  view: GiftView;
  incoming: boolean;
  onOpen: () => void;
  onPayBack: () => void;
  paying: boolean;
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
  const paid = giftPaidBack(view);
  const meta = t(
    `core:gift.${incoming ? 'in' : 'out'}.${giftStateKey(view, incoming)}`,
    {
      price,
      until: formatDateTime(gift.until),
      ...cap,
    }
  );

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
  } else if (!incoming && status === 'given' && view.purchase && !paid) {
    action = (
      <Button
        size="small"
        variant="contained"
        disabled={paying}
        onClick={onPayBack}
      >
        {t('core:gift.pay_back', { price, ...cap })}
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
   * Gifts made to the account that are settled: none has a line, but an
   * offer accepted here keeps its dialog open as it settles.
   */
  pastIncoming?: GiftView[];
  /** The account's primary name is for sale: Core refuses its purchases. */
  primaryForSale: boolean;
  onChanged: () => void;
}

/** Names offered to the account, and names it offered, while something is left to do. */
export function GiftsCard({
  incoming,
  outgoing,
  pastIncoming = [],
  primaryForSale,
  onChanged,
}: GiftsCardProps) {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const [open, setOpen] = useState<string | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const pendingTxs = useAtomValue(pendingTxsAtom);
  const openView =
    [...incoming, ...pastIncoming].find(
      (view) => view.gift.pkg.packageIdentifier === open
    ) ?? null;

  const payBack = async (view: GiftView) => {
    const { gift } = view;
    const amount = fromAtomic(gift.tx.amount);
    setPaying(gift.pkg.packageIdentifier);
    const loadId = showLoading(t('core:gift.paying', cap));
    try {
      await qortalRequest({
        action: 'SEND_COIN',
        coin: 'QORT',
        recipient: gift.pkg.transferee.address,
        amount,
      });
      notePaidBack(gift);
      showSuccess(t('core:gift.paid', cap));
    } catch (error) {
      showError(
        error instanceof Error && error.message
          ? error.message
          : t('core:gift.pay_failed', cap)
      );
    } finally {
      dismissToast(loadId);
      setPaying(null);
      onChanged();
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
              onOpen={() => setOpen(view.gift.pkg.packageIdentifier)}
              onPayBack={() => void payBack(view)}
              paying={paying === view.gift.pkg.packageIdentifier}
              pending={isNamePendingTx(view.gift.pkg.transferName, pendingTxs)}
            />
          ))}
        </Lines>
      </>
    );

  const dialog = (
    <AcceptGiftDialog
      view={openView}
      primaryForSale={primaryForSale}
      pending={
        openView !== null &&
        isNamePendingTx(openView.gift.pkg.transferName, pendingTxs)
      }
      onClose={() => setOpen(null)}
      onChanged={onChanged}
    />
  );
  // The last gift settled while its dialog shows: the dialog stays, the card goes.
  if (incoming.length === 0 && outgoing.length === 0)
    return openView ? dialog : null;

  return (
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
      {dialog}
    </Card>
  );
}
