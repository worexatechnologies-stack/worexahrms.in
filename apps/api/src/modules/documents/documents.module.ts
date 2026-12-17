import { Module } from '@nestjs/common';
import { DocumentsController } from './presentation/controllers/documents.controller';
import { DocumentsService } from './application/services/documents.service';
import { DOCUMENTS_REPOSITORY } from './domain/interfaces/documents-repository.interface';
import { PrismaDocumentsRepository } from './infrastructure/persistence/prisma-documents.repository';

@Module({
  controllers: [DocumentsController],
  providers: [
    DocumentsService,
    { provide: DOCUMENTS_REPOSITORY, useClass: PrismaDocumentsRepository },
  ],
  exports: [DocumentsService],
})
export class DocumentsModule {}
