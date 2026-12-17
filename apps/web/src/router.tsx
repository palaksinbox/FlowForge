/**
 * Routes. Screens come from the slices; the app only decides which one shows where.
 *   /                                   workflow list
 *   /workflows/new                      editor for a new workflow
 *   /workflows/:id?mode=runs&run=&node= editor; runs mode shows the run panel
 */
import { createRootRoute, createRoute, createRouter, useNavigate } from '@tanstack/react-router';
import { useSession, useSignOut } from '@flowforge/auth/web';
import { WorkflowListScreen } from '@flowforge/workflows/web';
import { RootLayout } from './screens/RootLayout';
import { parseWorkflowSearch } from './routing/search';
import { WorkflowScreen } from './screens/WorkflowScreen';

const rootRoute = createRootRoute({ component: RootLayout });

const listRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: function ListRoute() {
    const navigate = useNavigate();
    const session = useSession();
    const signOut = useSignOut();
    return (
      <WorkflowListScreen
        userEmail={session.data?.email}
        onOpen={(id) => navigate({ to: '/workflows/$workflowId', params: { workflowId: id } })}
        onCreate={() => navigate({ to: '/workflows/$workflowId', params: { workflowId: 'new' } })}
        onSignOut={() => signOut.mutate()}
      />
    );
  },
});

const workflowRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/workflows/$workflowId',
  validateSearch: parseWorkflowSearch,
  component: function WorkflowRoute() {
    const { workflowId } = workflowRoute.useParams();
    const search = workflowRoute.useSearch();
    return <WorkflowScreen key={workflowId === 'new' ? 'new' : 'saved'} workflowId={workflowId === 'new' ? null : workflowId} search={search} />;
  },
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([listRoute, workflowRoute]),
  defaultPreload: false,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
