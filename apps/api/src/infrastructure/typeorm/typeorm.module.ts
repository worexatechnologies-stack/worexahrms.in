import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TYPEORM_ENTITIES } from './entities/index';
import { buildTypeormOptions } from './data-source';
import { SuperAdminTypeormRepository } from './repositories/super-admin.typeorm-repository';
import { TenantCompanyTypeormRepository } from './repositories/tenant-company.typeorm-repository';

@Global()
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: () => ({
        ...buildTypeormOptions(true),
        autoLoadEntities: true,
        retryAttempts: 3,
      }),
    }),
    TypeOrmModule.forFeature(TYPEORM_ENTITIES),
  ],
  providers: [SuperAdminTypeormRepository, TenantCompanyTypeormRepository],
  exports: [
    TypeOrmModule,
    SuperAdminTypeormRepository,
    TenantCompanyTypeormRepository,
  ],
})
export class TypeormDatabaseModule {}
