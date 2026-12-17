import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  PlatformAuditLogEntity,
  SuperAdminEntity,
} from '../entities/index';

@Injectable()
export class SuperAdminTypeormRepository {
  constructor(
    @InjectRepository(SuperAdminEntity)
    private readonly superAdmins: Repository<SuperAdminEntity>,
    @InjectRepository(PlatformAuditLogEntity)
    private readonly platformLogs: Repository<PlatformAuditLogEntity>,
  ) {}

  findByEmail(email: string): Promise<SuperAdminEntity | null> {
    return this.superAdmins.findOne({
      where: { email: email.trim().toLowerCase() },
    });
  }

  findById(id: string): Promise<SuperAdminEntity | null> {
    return this.superAdmins.findOne({ where: { id } });
  }

  async logPlatformAction(input: {
    superAdminId: string;
    action: string;
    targetCompanyId?: string | null;
    metadata?: Record<string, unknown> | null;
    ipAddress?: string | null;
  }): Promise<PlatformAuditLogEntity> {
    const entry = this.platformLogs.create({
      superAdminId: input.superAdminId,
      action: input.action,
      targetCompanyId: input.targetCompanyId ?? null,
      metadata: input.metadata ?? null,
      ipAddress: input.ipAddress ?? null,
    });
    return this.platformLogs.save(entry);
  }
}
