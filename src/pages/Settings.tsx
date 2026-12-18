import { styled } from '@mui/material/styles';
import { Avatar, IconButton, Tooltip, Typography } from '@mui/material';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import { useAtomValue } from 'jotai';
import { showSuccess, useGlobal } from 'qapp-core';
import { useTranslation } from 'react-i18next';
import { ThemePicker, type ThemePickerProps } from '../hub-theme';
import { namesAtom, primaryNameAtom } from '../state/global/names';
import { PageHeader } from '../components/layout/PageHeader';
import { PageBody } from '../components/layout/PageBody';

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

function shortAddress(address: string): string {
  if (address.length <= 14) return address;
  return `${address.slice(0, 7)}…${address.slice(-6)}`;
}

export const Settings = () => {
  const { t } = useTranslation(['core']);
  const { auth } = useGlobal();
  const address = auth?.address ?? '';
  const primaryName = useAtomValue(primaryNameAtom);
  const names = useAtomValue(namesAtom);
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

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(address);
      showSuccess(t('core:settings.copied', cap));
    } catch {
      // The clipboard can be unavailable in some webviews; the address is still shown.
    }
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
              <Avatar
                sx={{ width: 44, height: 44 }}
                src={
                  primaryName
                    ? `/arbitrary/THUMBNAIL/${encodeURIComponent(primaryName)}/qortal_avatar`
                    : undefined
                }
                alt={primaryName || ''}
              >
                {(primaryName || address).charAt(0)}
              </Avatar>
              <Copy>
                <Typography sx={{ fontWeight: 700 }} noWrap>
                  {primaryName || t('core:settings.no_primary_name', cap)}
                </Typography>
                <Typography variant="body2" color="text.secondary" noWrap>
                  {address
                    ? t('core:settings.names_owned', {
                        ...cap,
                        count: names.length,
                      })
                    : t('core:settings.not_signed_in', cap)}
                </Typography>
              </Copy>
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
                <Tooltip title={t('core:settings.copy_address', cap)}>
                  <IconButton
                    aria-label={t('core:settings.copy_address', cap)}
                    onClick={copyAddress}
                  >
                    <ContentCopyOutlinedIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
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
