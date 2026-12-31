import { Alert } from '@mui/material';
import { useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import { useOpenOffer } from '../../hooks/useOpenOffer';
import { namesAtom, primaryNameAtom } from '../../state/global/names';
import { formatDateTime, shortAddress } from '../../utils/format';
import { TX_EXPIRY_MS } from '../../utils/sellNameTx';
import { strikeNames } from '../../utils/strikeNames';

/**
 * For wherever the account can get another name: a warning while its only one
 * is offered to someone. Core refuses the signed sale of a primary name whose
 * owner has another by then, so they couldn't accept it any more.
 */
export function OnlyNameOffered() {
  const { t } = useTranslation(['core']);
  const names = useAtomValue(namesAtom);
  const primaryName = useAtomValue(primaryNameAtom);
  const only = names.length === 1 && names[0].name === primaryName;
  const { offer } = useOpenOffer(primaryName, only);
  if (offer.kind !== 'offered') return null;
  const { transferee } = offer.gift.pkg;
  const recipient = transferee.name ?? shortAddress(transferee.address);
  return (
    <Alert severity="warning">
      {strikeNames(
        t('core:gift.only_offered', {
          name: primaryName,
          recipient,
          until: formatDateTime(offer.gift.tx.timestamp + TX_EXPIRY_MS),
          postProcess: 'capitalizeFirstChar',
        }),
        [primaryName, recipient]
      )}
    </Alert>
  );
}
