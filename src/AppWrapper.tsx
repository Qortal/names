import { GlobalProvider } from 'qapp-core';
import { publicSalt } from './qapp-config.ts';
import { PendingTxsProvider } from './state/contexts/PendingTxsProvider.tsx';
import Layout from './styles/Layout.tsx';

export const AppWrapper = () => {
  return (
    <GlobalProvider
      config={{
        // The app reads the balance itself (useBalance): this provider's is 0
        // whenever a read fails.
        auth: { authenticateOnMount: true },
        publicSalt: publicSalt,
        appName: 'names',
        enableGlobalVideoFeature: false,
      }}
    >
      <PendingTxsProvider>
        <Layout />
      </PendingTxsProvider>
    </GlobalProvider>
  );
};
