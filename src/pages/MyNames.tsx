import { useCallback, useEffect, useMemo, useState } from 'react';
import { styled } from '@mui/material/styles';
import { useAtom, useAtomValue } from 'jotai';
import { useGlobal } from 'qapp-core';
import { useTranslation } from 'react-i18next';
import {
  myNamesSortAtom,
  namesAtom,
  namesStatusAtom,
  primaryNameAtom,
} from '../state/global/names';
import { NameTable } from '../components/Tables/NameTable';
import RegisterName from '../components/RegisterName';
import { PageHeader } from '../components/layout/PageHeader';
import { PageBody } from '../components/layout/PageBody';
import { PendingTxsList } from '../components/PendingTxsList';
import { AccountOverview } from '../components/AccountOverview';
import { GiftsCard } from '../components/gifts/GiftsCard';
import { NamesToolbar } from '../components/names/NamesToolbar';
import { useCompactOnScroll } from '../hooks/useCompactOnScroll';
import { useStickyHeights } from '../hooks/useStickyHeights';
import { useGifts } from '../hooks/useGifts';
import { useHasNameTrades } from '../hooks/useNameHistory';
import { useNameData } from '../hooks/useNameData';
import { usePrimaryForSale } from '../hooks/usePrimaryForSale';
import { shortAddress } from '../utils/format';
import { scrollParent } from '../utils/scrollParent';
import { strikeNames } from '../utils/strikeNames';

/**
 * The account card, kept at the top while the page scrolls under it, with
 * the page's own colour just above and below it, so the names scrolling
 * under it never show around it.
 */
const StickyCard = styled('div')(({ theme }) => ({
  position: 'sticky',
  top: 0,
  zIndex: 3,
  margin: theme.spacing(-1, 0),
  padding: theme.spacing(1, 0),
  paddingTop: `calc(${theme.spacing(1)} + var(--hub-safe-top))`,
  backgroundColor: theme.palette.background.default,
}));

export const MyNames = () => {
  const { t } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  const names = useAtomValue(namesAtom);
  const status = useAtomValue(namesStatusAtom);
  const primaryName = useAtomValue(primaryNameAtom);
  const { auth } = useGlobal();
  const signedIn = Boolean(auth?.address);
  const { reloadMyNames } = useNameData();
  const gifts = useGifts(auth?.address ?? null);
  // Asked again as names come and go, until the account has sold or bought one.
  const traded = useHasNameTrades(auth?.address ?? null, names.length);
  const hasHistory =
    traded ||
    gifts.incoming.length +
      gifts.outgoing.length +
      gifts.past.incoming.length +
      gifts.past.outgoing.length >
      0;
  const primaryForSale = usePrimaryForSale();
  // Names with an offer still open, for the rows: no second offer meanwhile.
  const giftOffers = useMemo(() => {
    const offers: Record<string, string> = {};
    for (const view of gifts.outgoing) {
      if (view.status !== 'open' && view.status !== 'listed') continue;
      const { transferee, transferName } = view.gift.pkg;
      offers[transferName] =
        transferee.name ?? shortAddress(transferee.address);
    }
    return offers;
  }, [gifts.outgoing]);
  const [value, setValue] = useState('');
  const [filterValue, setFilterValue] = useState('');
  const [sort, setSort] = useAtom(myNamesSortAtom);
  // The page scrolls as one, from anywhere on it: the account card, then the
  // primary name and the search under it stay at the top, and the names
  // scroll under them. Undefined until the page has looked for its scroller.
  const [scroller, setScroller] = useState<HTMLElement | null>();
  const findScroller = useCallback((el: HTMLDivElement | null) => {
    if (el) setScroller(scrollParent(el));
  }, []);
  // The card folds to a slim bar while the page is scrolled down, and the
  // primary name's row into it.
  const fold = useCompactOnScroll(scroller ?? null);
  const sticky = useStickyHeights(scroller ?? null);
  // The page opens at its top, and leaves the next one at its top too: the
  // app's main area stays the same while pages come and go in it.
  useEffect(() => {
    if (!scroller) return;
    scroller.scrollTop = 0;
    return () => {
      scroller.scrollTop = 0;
    };
  }, [scroller]);

  useEffect(() => {
    const handler = setTimeout(() => setFilterValue(value), 300);
    return () => clearTimeout(handler);
  }, [value]);

  const activeFilter = filterValue;

  const primary = names.find((item) => item.name === primaryName);
  // The primary name comes first and stays whatever the search; the rest keep
  // the node's order, which the table sorts.
  const filteredNames = useMemo(() => {
    const lowerFilter = activeFilter.trim().toLowerCase();
    const rest = names.filter(
      (item) =>
        item !== primary &&
        (!lowerFilter || item.name.toLowerCase().includes(lowerFilter))
    );
    return primary ? [primary, ...rest] : rest;
  }, [names, activeFilter, primary]);
  const otherNames = names.length - (primary ? 1 : 0);

  const owned =
    status === 'ready'
      ? t('core:settings.names_owned', { ...cap, count: names.length })
      : '';
  const subtitle = !signedIn
    ? undefined
    : [primaryName, owned].filter(Boolean).join(' · ') || undefined;

  return (
    <>
      <PageHeader
        // The slim card takes its place at the top, with the name in it.
        sticky={false}
        title={t('core:header.my_names', cap)}
        subtitle={subtitle && strikeNames(subtitle, [primaryName])}
      />
      <PageBody
        ref={findScroller}
        $maxWidth={880}
        // The card folding moves what is under it; the page keeps its scroll
        // position rather than chasing a name on screen.
        sx={{ flex: '1 0 auto', overflowAnchor: 'none' }}
      >
        {/* Signed out, there is no card, and no room is kept for one. */}
        {signedIn ? (
          <StickyCard ref={sticky.cardRef}>
            <AccountOverview
              compact={fold.compact}
              history={hasHistory}
              newName
            />
          </StickyCard>
        ) : null}
        <PendingTxsList />
        <GiftsCard
          incoming={gifts.incoming}
          outgoing={gifts.outgoing}
          pastIncoming={gifts.past.incoming}
          pastOutgoing={gifts.past.outgoing}
          primaryForSale={primaryForSale}
          onChanged={gifts.reload}
        />
        <NameTable
          names={filteredNames}
          primaryName={primaryName}
          totalNames={names.length}
          status={status}
          filter={activeFilter}
          signedIn={signedIn}
          onRetry={() => void reloadMyNames()}
          registerAction={<RegisterName />}
          toolbar={
            <NamesToolbar
              search={value}
              onSearch={setValue}
              sort={sort}
              onSort={setSort}
              tools={otherNames > 1}
              onSearchFocus={fold.hold}
            />
          }
          sort={sort}
          scrollParent={scroller}
          headRef={sticky.headRef}
          compact={fold.compact}
          giftOffers={giftOffers}
          onGiftSent={() => void gifts.reload()}
        />
      </PageBody>
    </>
  );
};
