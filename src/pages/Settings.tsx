import { styled } from '@mui/material/styles';
import { Avatar, Typography } from '@mui/material';
import { useAtomValue } from 'jotai';
import { useGlobal } from 'qapp-core';
import { useTranslation } from 'react-i18next';
import { ThemePicker, type ThemePickerProps } from '../hub-theme';
import {
  namesAtom,
  namesStatusAtom,
  primaryNameAtom,
} from '../state/global/names';
import { PageHeader } from '../components/layout/PageHeader';
import { PageBody } from '../components/layout/PageBody';
import { CopyAddressButton } from '../components/names/CopyAddressButton';
import { NameAvatar } from '../components/names/NameAvatar';
import { SignInButton } from '../components/SignInButton';
import { nameInitial } from '../utils/avatar';
import { shortAddress } from '../utils/format';
import { NameText } from '../components/names/NameText';

const Section = styled('section')(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  gap: theme.spacing(1),
}));

const SectionTitle = styled(Typography)(({ theme }) => ({
  color: theme.palette.text.secondary,
  fontSize: 12,
  fontWeight: 700,
  letterSpacing: '0.08em',
  textTransform: 'uppercase',
  padding: theme.spacing(0, 0.5),
})) as typeof Typography;

const Card = styled('div')(({ theme }) => ({
  backgroundColor: theme.palette.background.paper,
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  overflow: 'hidden',
}));

const Row = styled('div')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: theme.spacing(1.5),
  minHeight: 56,
  padding: theme.spacing(1.25, 2),
  '& + &': { borderTop: `1px solid ${theme.palette.divider}` },
}));

const Copy = styled('div')({ flex: 1, minWidth: 0 });

export const Settings = () => {
  const { t } = useTranslation(['core']);
  const { auth } = useGlobal();
  const address = auth?.address ?? '';
  const primaryName = useAtomValue(primaryNameAtom);
  const names = useAtomValue(namesAtom);
  const read = useAtomValue(namesStatusAtom) === 'ready' || names.length > 0;
  const cap = { postProcess: 'capitalizeFirstChar' };

  const themeLabels: ThemePickerProps['labels'] = {
    hub30: { description: t('core:settings.theme_hub30', cap) },
    hub20: { description: t('core:settings.theme_hub20', cap) },
    black: {
      name: t('core:settings.theme_black_name', cap),
      description: t('core:settings.theme_black', cap),
    },
    white: {
      name: t('core:settings.theme_white_name', cap),
      description: t('core:settings.theme_white', cap),
    },
  };

  return (
    <>
      <PageHeader title={t('core:header.settings', cap)} />
      <PageBody $maxWidth={720}>
        <Section>
          <SectionTitle component="h2">
            {t('core:settings.account', cap)}
          </SectionTitle>
          <Card>
            <Row>
              {primaryName ? (
                <NameAvatar name={primaryName} size={44} />
              ) : (
                <Avatar sx={{ width: 44, height: 44 }} alt="">
                  {nameInitial(address)}
                </Avatar>
              )}
              <Copy>
                <Typography sx={{ fontWeight: 700 }} noWrap={!!primaryName}>
                  {primaryName ? (
                    <NameText name={primaryName} />
                  ) : !address ? (
                    t('core:settings.not_signed_in', cap)
                  ) : read ? (
                    t('core:settings.no_primary_name', cap)
                  ) : (
                    shortAddress(address)
                  )}
                </Typography>
                {address && read ? (
                  <Typography variant="body2" color="text.secondary">
                    {t('core:settings.names_owned', {
                      ...cap,
                      count: names.length,
                    })}
                  </Typography>
                ) : null}
              </Copy>
              {address ? null : <SignInButton />}
            </Row>
            {address ? (
              <Row>
                <Copy>
                  <Typography variant="body2" color="text.secondary">
                    {t('core:settings.address', cap)}
                  </Typography>
                  <Typography
                    sx={{ fontFamily: 'ui-monospace, monospace', fontSize: 14 }}
                    noWrap
                    title={address}
                  >
                    {shortAddress(address)}
                  </Typography>
                </Copy>
                <CopyAddressButton address={address} />
              </Row>
            ) : null}
          </Card>
        </Section>

        <Section>
          <SectionTitle component="h2">
            {t('core:settings.appearance', cap)}
          </SectionTitle>
          <ThemePicker
            label={t('core:settings.theme', cap)}
            labels={themeLabels}
          />
        </Section>

        <Section>
          <SectionTitle component="h2">
            {t('core:settings.about', cap)}
          </SectionTitle>
          <Card>
            <Row>
              <Copy>
                <Typography sx={{ fontWeight: 700 }}>
                  Names {__APP_VERSION__}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {t('core:settings.about_blurb', cap)}
                </Typography>
              </Copy>
            </Row>
          </Card>
        </Section>
      </PageBody>
    </>
  );
};

export default Settings;
