import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { IsDateString, IsOptional, IsString, MinLength } from 'class-validator';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import { formatDateIst, formatDateTimeIst, isUuid } from '../../../../shared/utils/response.util';

export class CreateHolidayDto {
  @IsString()
  @MinLength(1)
  title!: string;

  @IsDateString()
  date!: string;

  @IsOptional()
  @IsString()
  description?: string;
}

export class UpdateHolidayDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsOptional()
  @IsString()
  description?: string;
}

@Injectable()
export class HolidaysService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthenticatedUser) {
    const rows = await this.prisma.holiday.findMany({
      where: { companyId: user.companyId },
      orderBy: { date: 'asc' },
    });

    return rows.map((h) => ({
      id: h.id,
      title: h.title,
      date: formatDateIst(h.date),
      description: h.description ?? null,
      created_at: formatDateTimeIst(h.createdAt),
    }));
  }

  async create(user: AuthenticatedUser, dto: CreateHolidayDto) {
    const dateVal = new Date(`${dto.date.slice(0, 10)}T00:00:00.000Z`);
    const existing = await this.prisma.holiday.findFirst({
      where: { companyId: user.companyId, date: dateVal },
    });
    if (existing) throw new ConflictException('A holiday on this date already exists.');

    const created = await this.prisma.holiday.create({
      data: {
        companyId: user.companyId,
        title: dto.title.trim(),
        date: dateVal,
        description: dto.description?.trim() || null,
      },
    });
    return { id: created.id };
  }

  async update(user: AuthenticatedUser, id: string, dto: UpdateHolidayDto) {
    const existing = await this.prisma.holiday.findFirst({
      where: isUuid(id) ? { id, companyId: user.companyId } : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!existing) throw new NotFoundException('Holiday not found.');

    const update: Record<string, any> = {};
    if (dto.title !== undefined) update.title = dto.title.trim();
    if (dto.date !== undefined) {
      const nextDate = new Date(`${dto.date.slice(0, 10)}T00:00:00.000Z`);
      const dup = await this.prisma.holiday.findFirst({
        where: { companyId: user.companyId, date: nextDate, id: { not: existing.id } },
        select: { id: true },
      });
      if (dup) throw new ConflictException('A holiday on this date already exists.');
      update.date = nextDate;
    }
    if (dto.description !== undefined) update.description = dto.description?.trim() || null;
    if (Object.keys(update).length === 0) throw new BadRequestException('No fields to update.');

    await this.prisma.holiday.update({ where: { id: existing.id }, data: update });
  }

  async remove(user: AuthenticatedUser, id: string) {
    const existing = await this.prisma.holiday.findFirst({
      where: isUuid(id) ? { id, companyId: user.companyId } : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!existing) throw new NotFoundException('Holiday not found.');
    await this.prisma.holiday.delete({ where: { id: existing.id } });
  }
}
