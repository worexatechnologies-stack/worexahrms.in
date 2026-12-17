import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../../infrastructure/database/prisma.service';
import { AuthenticatedUser } from '../../../../core/decorators/current-user.decorator';
import { formatDateTimeIst, isUuid } from '../../../../shared/utils/response.util';

@Injectable()
export class RecruitmentService {
  constructor(private readonly prisma: PrismaService) {}

  async getStats(user: AuthenticatedUser) {
    const [totalJobs, openJobs, allApplicants] = await Promise.all([
      this.prisma.jobPosting.count({ where: { companyId: user.companyId } }),
      this.prisma.jobPosting.count({ where: { companyId: user.companyId, status: 'open' } }),
      this.prisma.applicant.findMany({ where: { companyId: user.companyId }, take: 5000 }),
    ]);

    const totalApplicants = allApplicants.length;
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const newApplicants = allApplicants.filter((a) => a.appliedAt >= monthStart).length;
    const hired = allApplicants.filter((a) => a.stage === 'hired').length;
    const hireRate = totalApplicants > 0 ? Math.round((hired / totalApplicants) * 1000) / 10 : 0;

    const stages: Record<string, number> = {
      applied: 0,
      screening: 0,
      interview: 0,
      offered: 0,
      hired: 0,
      rejected: 0,
    };
    for (const app of allApplicants) {
      if (stages[app.stage] !== undefined) stages[app.stage]++;
    }

    return {
      total_jobs: totalJobs,
      open_jobs: openJobs,
      total_applicants: totalApplicants,
      new_applicants_this_month: newApplicants,
      hired,
      hire_rate: hireRate,
      stage_breakdown: stages,
    };
  }

  async getPipeline(user: AuthenticatedUser) {
    const rows = await this.prisma.applicant.findMany({
      where: { companyId: user.companyId },
      orderBy: { appliedAt: 'desc' },
      take: 5000,
    });
    const applications = rows.map((a) => ({
      id: a.id,
      job_id: a.jobId,
      name: a.name,
      candidate_name: a.candidateName || a.name,
      email: a.email ?? '',
      phone: a.phone ?? '',
      position: a.position ?? '',
      department: a.department ?? '',
      source: a.source || 'Direct',
      interview_date: a.interviewDate ?? '',
      experience_years: a.experienceYears,
      location: a.location ?? '',
      employment_type: a.employmentType ?? 'Full time',
      recruiter_notes: a.recruiterNotes ?? '',
      stage: a.stage,
      rating: a.rating,
      notes: a.notes ?? [],
      applied_at: formatDateTimeIst(a.appliedAt),
      created_at: formatDateTimeIst(a.appliedAt),
      updated_at: formatDateTimeIst(a.updatedAt),
    }));
    return { applications };
  }

  async addCandidate(user: AuthenticatedUser, body: Record<string, any>) {
    const candidateName = String(body.candidate_name || body.name || '').trim();
    const position = String(body.position || '').trim();
    if (!candidateName || !position) {
      throw new BadRequestException('candidate_name and position are required.');
    }

    const created = await this.prisma.applicant.create({
      data: {
        companyId: user.companyId,
        name: candidateName,
        candidateName,
        email: body.email ? String(body.email).trim().toLowerCase() : null,
        phone: body.phone ? String(body.phone).trim() : null,
        position,
        department: String(body.department || 'Engineering').trim(),
        source: String(body.source || 'Direct').trim(),
        interviewDate: body.interview_date ? String(body.interview_date).trim() : null,
        experienceYears:
          body.experience_years !== undefined && body.experience_years !== ''
            ? Number(body.experience_years)
            : null,
        location: body.location ? String(body.location).trim() : null,
        employmentType: String(body.employment_type || 'Full time').trim(),
        recruiterNotes: body.notes ? String(body.notes).trim() : null,
        stage: 'applied',
        notes: [],
        rating: 0,
        createdBy: user.id,
      },
    });

    return {
      id: created.id,
      candidate_name: created.candidateName,
      position: created.position,
      stage: created.stage,
      applied_at: formatDateTimeIst(created.appliedAt),
    };
  }

  async updateCandidate(user: AuthenticatedUser, id: string, body: Record<string, any>) {
    const stage = String(body.stage || '');
    const valid = ['applied', 'screening', 'interview', 'offer', 'offered', 'hired', 'rejected'];
    if (!valid.includes(stage)) throw new BadRequestException('Invalid candidate stage.');

    const existing = await this.prisma.applicant.findFirst({
      where: isUuid(id) ? { id, companyId: user.companyId } : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!existing) throw new NotFoundException('Candidate not found.');

    await this.prisma.applicant.update({
      where: { id: existing.id },
      data: { stage: stage === 'offer' ? 'offered' : stage },
    });
  }

  async deleteCandidate(user: AuthenticatedUser, id: string) {
    const existing = await this.prisma.applicant.findFirst({
      where: isUuid(id) ? { id, companyId: user.companyId } : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!existing) throw new NotFoundException('Candidate not found.');
    await this.prisma.applicant.delete({ where: { id: existing.id } });
  }

  async listJobs(user: AuthenticatedUser, query: { status?: string; department?: string }) {
    const where: any = { companyId: user.companyId };
    if (query.status) where.status = query.status;
    if (query.department) where.department = query.department;

    const jobs = await this.prisma.jobPosting.findMany({
      where,
      include: { _count: { select: { applicants: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    return jobs.map((j) => ({
      id: j.id,
      title: j.title,
      department: j.department,
      description: j.description ?? '',
      requirements: j.requirements ?? '',
      location: j.location,
      employment_type: j.employmentType,
      salary_range: j.salaryRange ?? '',
      status: j.status,
      applicant_count: j._count.applicants,
      created_at: formatDateTimeIst(j.createdAt),
      updated_at: formatDateTimeIst(j.updatedAt),
    }));
  }

  async createJob(user: AuthenticatedUser, body: Record<string, any>) {
    if (!body.title || !body.department) {
      throw new BadRequestException('title and department are required.');
    }
    const created = await this.prisma.jobPosting.create({
      data: {
        companyId: user.companyId,
        title: String(body.title).trim(),
        department: String(body.department).trim(),
        description: String(body.description || '').trim(),
        requirements: String(body.requirements || '').trim(),
        location: String(body.location || 'Office').trim(),
        employmentType: String(body.employment_type || 'full_time'),
        salaryRange: String(body.salary_range || '').trim(),
        status: 'open',
        createdBy: user.id,
      },
    });
    return {
      id: created.id,
      title: created.title,
      department: created.department,
      description: created.description ?? '',
      requirements: created.requirements ?? '',
      location: created.location,
      employment_type: created.employmentType,
      salary_range: created.salaryRange ?? '',
      status: created.status,
      created_at: formatDateTimeIst(created.createdAt),
    };
  }

  async updateJob(user: AuthenticatedUser, id: string, body: Record<string, any>) {
    const existing = await this.prisma.jobPosting.findFirst({
      where: isUuid(id) ? { id, companyId: user.companyId } : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!existing) throw new NotFoundException('Job posting not found.');

    const update: Record<string, any> = {};
    for (const [k, pk] of [
      ['title', 'title'],
      ['department', 'department'],
      ['description', 'description'],
      ['requirements', 'requirements'],
      ['location', 'location'],
      ['employment_type', 'employmentType'],
      ['salary_range', 'salaryRange'],
      ['status', 'status'],
    ]) {
      if (body[k] !== undefined) update[pk] = String(body[k]).trim();
    }
    await this.prisma.jobPosting.update({ where: { id: existing.id }, data: update });
  }

  async deleteJob(user: AuthenticatedUser, id: string) {
    const existing = await this.prisma.jobPosting.findFirst({
      where: isUuid(id) ? { id, companyId: user.companyId } : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!existing) throw new NotFoundException('Job posting not found.');
    await this.prisma.jobPosting.delete({ where: { id: existing.id } });
  }

  async addNote(user: AuthenticatedUser, id: string, text: string) {
    const existing = await this.prisma.applicant.findFirst({
      where: isUuid(id) ? { id, companyId: user.companyId } : { companyId: user.companyId, legacyMongoId: id },
    });
    if (!existing) throw new NotFoundException('Candidate not found.');

    const note = {
      text: (text || '').trim(),
      author: user.name || 'HR',
      created_at: formatDateTimeIst(new Date()),
    };
    const existingNotes = Array.isArray(existing.notes) ? (existing.notes as any[]) : [];
    if (existingNotes.length >= 100) {
      throw new BadRequestException('Maximum notes limit reached for this candidate.');
    }
    const notes = [...existingNotes, note];
    await this.prisma.applicant.update({ where: { id: existing.id }, data: { notes } });
    return note;
  }
}
