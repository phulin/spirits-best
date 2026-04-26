export type Bindings = {
  DB: D1Database;
  ASSETS: Fetcher;
  ENVIRONMENT: "development" | "production";
};

export type Vars = {
  userId: string;
};

export type AppEnv = { Bindings: Bindings; Variables: Vars };
