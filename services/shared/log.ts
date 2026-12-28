// One log format for every service, so the logs read like a story.
export function createLogger(service: string) {
  const write = (message: string) =>
    console.log(`[EVENT-DRIVEN] ${new Date().toISOString().slice(11, 23)} ${service.padEnd(13)} | ${message}`);

  return {
    info: (message: string) => write(message),
    error: (message: string, error: unknown) =>
      write(`ERROR ${message}: ${error instanceof Error ? error.message || error.name : String(error)}`),
  };
}

export type Logger = ReturnType<typeof createLogger>;

/** The first 8 characters are enough to follow one order in the logs. */
export const short = (id: string) => id.slice(0, 8);
