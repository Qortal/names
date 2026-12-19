import { useEffect, useMemo, useState } from 'react';
import { useAtomValue } from 'jotai';
import { useGlobal } from 'qapp-core';
import { useTranslation } from 'react-i18next';
import {
  namesAtom,
  namesStatusAtom,
  primaryNameAtom,
} from '../state/global/names';
import { NameTable } from '../components/Tables/NameTable';
import RegisterName from '../components/RegisterName';
import { PageHeader } from '../components/layout/PageHeader';
import { PageBody } from '../components/layout/PageBody';
import { PageSearch } from '../components/layout/PageSearch';
import { PendingTxsList } from '../components/PendingTxsList';
import { AccountOverview } from '../components/AccountOverview';
import { GiftsCard } from '../components/gifts/GiftsCard';
import { useGifts } from '../hooks/useGifts';
import { useNameData } from '../hooks/useNameData';
import { usePrimaryForSale } from '../hooks/usePrimaryForSale';
import { shortAddress } from '../utils/format';
import { strikeNames } from '../utils/strikeNames';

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

  useEffect(() => {
    const handler = setTimeout(() => setFilterValue(value), 300);
    return () => clearTimeout(handler);
  }, [value]);

  const activeFilter = filterValue;

  const filteredNames = useMemo(() => {
    const lowerFilter = activeFilter.trim().toLowerCase();
    const filtered = !lowerFilter
      ? names
      : names.filter((item) => item.name.toLowerCase().includes(lowerFilter));
    // The primary name first, the rest in the node's order.
    return [...filtered].sort((a, b) => {
      if (a.name === primaryName) return -1;
      if (b.name === primaryName) return 1;
      return 0;
    });
  }, [names, activeFilter, primaryName]);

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
        title={t('core:header.my_names', cap)}
        subtitle={subtitle && strikeNames(subtitle, [primaryName])}
        actions={<RegisterName />}
        search={
          signedIn ? (
            <PageSearch
              label={t('core:search.my_names', cap)}
              value={value}
              onChange={setValue}
            />
          ) : undefined
        }
      />
      <PageBody $maxWidth={880} sx={{ flex: 1, minHeight: 0 }}>
        <AccountOverview />
        <PendingTxsList />
        <GiftsCard
          incoming={gifts.incoming}
          outgoing={gifts.outgoing}
          primaryForSale={primaryForSale}
          onChanged={() => void gifts.reload()}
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
          giftOffers={giftOffers}
          onGiftSent={() => void gifts.reload()}
        />
      </PageBody>
    </>
  );
};
