export type Bindings = {
  DB: D1Database;
  ASSETS: Fetcher;
};

export type Vars = {
  userId: string;
};

export type AppEnv = { Bindings: Bindings; Variables: Vars };
