/** HTTP shapes shared by the webhooks controller and the webhooks web client. */

export type WebhookInfo = {
  /** Path to POST to, relative to the site origin: /api/hooks/<workflowId>/<token>. */
  path: string;
};

export type WebhookAccepted = { runId: string };
