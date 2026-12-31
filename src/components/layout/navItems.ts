import type { SvgIconComponent } from '@mui/icons-material';
import BadgeOutlinedIcon from '@mui/icons-material/BadgeOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import TravelExploreOutlinedIcon from '@mui/icons-material/TravelExploreOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';

export interface NavItem {
  /** i18n key under core:header */
  labelKey: string;
  path: string;
  Icon: SvgIconComponent;
}

export const NAV_ITEMS: NavItem[] = [
  { labelKey: 'my_names', path: '/', Icon: BadgeOutlinedIcon },
  { labelKey: 'market', path: '/market', Icon: StorefrontOutlinedIcon },
  { labelKey: 'find', path: '/find', Icon: TravelExploreOutlinedIcon },
];

const SETTINGS_ITEM: NavItem = {
  labelKey: 'settings',
  path: '/settings',
  Icon: SettingsOutlinedIcon,
};

/**
 * The pages in the navigation. Settings has its button on the account card
 * at the top of My names, so it is listed only without an account, when
 * that card isn't shown.
 */
export function navItems(signedIn: boolean): NavItem[] {
  return signedIn ? NAV_ITEMS : [...NAV_ITEMS, SETTINGS_ITEM];
}

export function isNavActive(pathname: string, path: string): boolean {
  if (path === '/') return pathname === '/' || pathname === '';
  return pathname === path || pathname.startsWith(`${path}/`);
}
