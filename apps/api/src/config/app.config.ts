export interface AppConfig {
  nodeEnv: string;
  port: number;
  apiPrefix: string;
  swaggerPath: string;
  swaggerEnabled: boolean;
}

export function getAppConfig(): AppConfig {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const normalizedEnv = nodeEnv.toLowerCase();
  const isProdLike = normalizedEnv === 'production' || normalizedEnv === 'staging';
  const swaggerEnabled =
    process.env.ENABLE_SWAGGER === 'true'
      ? true
      : process.env.ENABLE_SWAGGER === 'false'
        ? false
        : !isProdLike;

  return {
    nodeEnv,
    port: Number(process.env.PORT || 4000),
    apiPrefix: 'api/v1',
    swaggerPath: 'api/docs',
    swaggerEnabled,
  };
}
