import { afterEach, describe, expect, it } from 'vitest';
import i18n, { supportedLanguages } from './i18n';

const cap = { postProcess: 'capitalizeFirstChar' };

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('the first letter of a text', () => {
  it('is a capital', () => {
    expect(i18n.t('core:pending.title', cap)).toBe('Pending transactions');
    expect(i18n.t('core:pending.BUY_NAME', { name: 'bob', ...cap })).toBe(
      'Buying bob'
    );
  });

  it.each(supportedLanguages)(
    'stays as it is when a name comes first (%s)',
    async (language) => {
      await i18n.changeLanguage(language);
      for (const key of [
        'core:pending.REGISTER_NAME',
        'core:pending.BUY_NAME',
        'core:new_name.name_available',
        'core:gift.accept.status.gone',
        'core:warnings.primary_name_sell',
        'core:warnings.primary_name_give',
        'core:warnings.goes',
        'core:warnings.lost',
      ])
        expect(i18n.t(key, { name: 'newname', ...cap })).toContain('newname');
    }
  );
});
