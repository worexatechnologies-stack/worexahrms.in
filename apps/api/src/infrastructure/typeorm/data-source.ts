import 'reflect-metadata';
import * as path from 'path';
import * as dotenv from 'dotenv';
import { DataSource, DataSourceOptions } from 'typeorm';
import { getDatabaseConfig } from '../../config/database.config';
import { TYPEORM_ENTITIES } from './entities/index';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), 'apps/api/.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

export function getTypeormConnectionUrl(): string {
  const { typeormUrl } = getDatabaseConfig();
  if (typeormUrl) {
    return typeormUrl;
  }
  throw new Error('POSTGRES_* or TYPEORM_DATABASE_URL / DATABASE_URL must be configured');
}

export function buildTypeormOptions(isRuntime = false): DataSourceOptions {
  const migrationGlob = isRuntime
    ? path.join(__dirname, 'migrations/*{.js,.ts}')
    : path.join(__dirname, 'migrations/*.ts');
  const { typeormPoolMax } = getDatabaseConfig();

  return {
    type: 'postgres',
    url: getTypeormConnectionUrl(),
    entities: TYPEORM_ENTITIES,
    migrations: [migrationGlob],
    synchronize: false,
    logging: false,
    extra: {
      max: typeormPoolMax,
    },
  };
}

const AppDataSource = new DataSource(buildTypeormOptions(false));
export default AppDataSource;
