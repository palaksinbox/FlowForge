/** One JSON object per line, so logs can be filtered by runId and nodeId. Never pass secrets in fields. */
export type LogLevel = 'info' | 'warn' | 'error';
export type LogFields = Record<string, unknown>;
export type Logger = (level: LogLevel, message: string, fields?: LogFields) => void;

export const jsonLogger: Logger = (level, message, fields = {}) => {
  console.log(JSON.stringify({ t: new Date().toISOString(), level, msg: message, ...fields }));
};

export const silentLogger: Logger = () => {};
