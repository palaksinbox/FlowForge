import { useQueryClient } from '@tanstack/react-query';
import { Outlet } from '@tanstack/react-router';
import { useEffect } from 'react';
import { SignInScreen, sessionKey, useSession } from '@flowforge/auth/web';
import { SIGNED_OUT_EVENT } from '@flowforge/platform/web';
import { Banner, Button, Spinner } from '@flowforge/ui';
import styles from './RootLayout.module.css';

/** Shows the sign-in screen until there is a session, then the routed screen. */
export function RootLayout() {
  const session = useSession();
  const client = useQueryClient();

  // Any 401 from the API (an expired session) returns to sign-in.
  useEffect(() => {
    const signedOut = () => client.setQueryData(sessionKey, null);
    window.addEventListener(SIGNED_OUT_EVENT, signedOut);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, signedOut);
  }, [client]);

  if (session.isPending) {
    return (
      <div className={styles.center}>
        <Spinner size={22} label="Loading" />
      </div>
    );
  }
  if (session.error) {
    return (
      <div className={styles.center}>
        <Banner>{session.error.message}</Banner>
        <Button onClick={() => void session.refetch()}>Try again</Button>
      </div>
    );
  }
  return session.data ? <Outlet /> : <SignInScreen />;
}
