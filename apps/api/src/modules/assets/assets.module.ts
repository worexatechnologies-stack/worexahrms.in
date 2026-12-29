import { Module } from '@nestjs/common';
import { AssetsController } from './presentation/controllers/assets.controller';
import { AssetsService } from './application/services/assets.service';
import { ASSETS_REPOSITORY } from './domain/interfaces/assets-repository.interface';
import { PrismaAssetsRepository } from './infrastructure/persistence/prisma-assets.repository';

@Module({
  controllers: [AssetsController],
  providers: [
    AssetsService,
    { provide: ASSETS_REPOSITORY, useClass: PrismaAssetsRepository },
  ],
  exports: [AssetsService],
})
export class AssetsModule {}
