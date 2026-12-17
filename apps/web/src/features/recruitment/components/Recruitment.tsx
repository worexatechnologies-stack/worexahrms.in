'use client';

import React from 'react';
import { useMemo, useState } from 'react'
import { BriefcaseBusiness, Plus, Search, Users, CalendarDays, X, Loader2, ArrowUpRight, Mail, Phone, Clock3, CheckCircle2, UserRoundPlus } from 'lucide-react'
import { useCreateRecruitmentMutation, useDeleteRecruitmentMutation, useGetEmployeesQuery, useGetRecruitmentsQuery, useUpdateRecruitmentMutation } from '@/hooks/api'
import { useToast } from '@/App'

const stages = ['applied', 'screening', 'interview', 'offer', 'hired', 'rejected']
const label = value => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase())
const blank = { candidate_name: '', email: '', phone: '', position: '', department: 'Engineering', stage: 'applied', source: 'LinkedIn', notes: '', interview_date: '', experience_years: '', location: '', employment_type: 'Full time' }

export default function Recruitment() {
  const { data, isLoading } = useGetRecruitmentsQuery({})
  const { data: empData } = useGetEmployeesQuery({ per_page: 500 })
  const [createItem, { isLoading: saving }] = useCreateRecruitmentMutation()
  const [updateItem] = useUpdateRecruitmentMutation()
  const [deleteItem] = useDeleteRecruitmentMutation()
  const { toast } = useToast()
  const [query, setQuery] = useState('')
  const [stageFilter, setStageFilter] = useState('all')
  const [departmentFilter, setDepartmentFilter] = useState('all')
  const [sortOrder, setSortOrder] = useState('recent')
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(blank)
  const list = data?.data?.applications || data?.data?.recruitments || data?.data || []
  const items = Array.isArray(list) ? list : []
  const departments = [...new Set(items.map(item => item.department).filter(Boolean))].sort()
  const filtered = useMemo(() => items.filter(item => {
    const normalizedStage = (item.stage || item.status) === 'offered' ? 'offer' : (item.stage || item.status)
    return `${item.candidate_name || item.name || ''} ${item.position || item.job_title || ''} ${item.department || ''} ${item.email || ''}`.toLowerCase().includes(query.toLowerCase()) && (stageFilter === 'all' || normalizedStage === stageFilter) && (departmentFilter === 'all' || item.department === departmentFilter)
  }).sort((a,b) => sortOrder === 'role' ? String(a.position || a.job_title || '').localeCompare(String(b.position || b.job_title || '')) : sortOrder === 'name' ? String(a.candidate_name || a.name || '').localeCompare(String(b.candidate_name || b.name || '')) : String(b.created_at || b.applied_at || '').localeCompare(String(a.created_at || a.applied_at || ''))), [items, query, stageFilter, departmentFilter, sortOrder])
  const counts = Object.fromEntries(stages.map(stage => [stage, items.filter(item => ((item.stage || item.status) === 'offered' ? 'offer' : item.stage || item.status) === stage).length]))
  const interviewsThisWeek = items.filter(item => {
    if (!item.interview_date) return false
    const date = new Date(`${item.interview_date}T00:00:00`)
    const today = new Date(); today.setHours(0,0,0,0)
    const weekEnd = new Date(today); weekEnd.setDate(today.getDate() + 7)
    return date >= today && date <= weekEnd
  }).length
  const employees = empData?.data?.employees || empData?.data || []
  const save = async event => {
    event.preventDefault()
    try {
      const payload = {
        ...form,
        experience_years: form.experience_years === '' ? undefined : Number(form.experience_years),
      }
      await createItem(payload).unwrap(); setForm(blank); setShowForm(false); toast('Candidate added to the hiring pipeline', 'success')
    }
    catch (error) { toast(error?.data?.message || 'Could not save candidate', 'error') }
  }
  const move = async (item, stage) => {
    try { await updateItem({ id: item.id, data: { stage } }).unwrap(); toast(`Candidate moved to ${label(stage)}`, 'success') }
    catch (error) { toast(error?.data?.message || 'Could not update candidate', 'error') }
  }
  const remove = async item => { if (!window.confirm(`Remove ${item.candidate_name || item.name} from the pipeline?`)) return; try { await deleteItem(item.id).unwrap(); toast('Candidate removed', 'success') } catch { toast('Could not remove candidate', 'error') } }
  return <main className="people-module">
    <section className="people-hero"><div><span className="people-eyebrow"><BriefcaseBusiness size={14}/> PEOPLE · TALENT ACQUISITION</span><h1>Talent &amp; hiring</h1><p>A structured candidate experience, from application to offer, for every team.</p><div className="talent-hero-meta"><span><CheckCircle2 size={13}/> {items.length} candidate records</span><span><Clock3 size={13}/> {interviewsThisWeek} interviews in the next 7 days</span></div></div><button className="people-primary" onClick={() => setShowForm(true)}><UserRoundPlus size={16}/> Add candidate</button></section>
    <section className="people-stat-grid">{[['Active pipeline', items.filter(x => !['hired','rejected'].includes(x.stage || x.status)).length, 'Candidates moving through hiring', BriefcaseBusiness], ['Interviews', counts.interview || 0, `${interviewsThisWeek} scheduled in the next 7 days`, CalendarDays], ['Offers', counts.offer || 0, 'Awaiting candidate decisions', CheckCircle2], ['Hires', counts.hired || 0, `${employees.length} employees in the directory`, Users]].map(([title, value, hint, Icon]: any[]) => <article className="people-stat talent-stat" key={title}><span className="talent-stat-icon"><Icon size={16}/></span><span>{title}</span><strong>{value}</strong><small>{hint}</small></article>)}</section>
    <section className="people-panel"><div className="people-panel-head"><div><h2>Hiring pipeline</h2><p>Review candidate details and keep each next step visible.</p></div><div className="people-filters"><label className="people-search"><Search size={15}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search name, role, email"/></label><select aria-label="Filter by stage" value={stageFilter} onChange={e=>setStageFilter(e.target.value)}><option value="all">All stages</option>{stages.map(stage=><option key={stage} value={stage}>{label(stage)}</option>)}</select><select aria-label="Filter by team" value={departmentFilter} onChange={e=>setDepartmentFilter(e.target.value)}><option value="all">All teams</option>{departments.map(team=><option key={team} value={team}>{team}</option>)}</select><select aria-label="Sort candidates" value={sortOrder} onChange={e=>setSortOrder(e.target.value)}><option value="recent">Most recent</option><option value="name">Name A–Z</option><option value="role">Role A–Z</option></select></div></div>
      <div className="pipeline-strip">{stages.slice(0,5).map((stage,i)=><button type="button" className={`pipeline-stage ${stageFilter===stage?'selected':''}`} key={stage} onClick={()=>setStageFilter(stageFilter===stage?'all':stage)}><span className="pipeline-step">{i+1}</span><span>{label(stage)}</span><b>{counts[stage] || 0}</b></button>)}</div>
      {isLoading ? <div className="people-empty"><Loader2 className="spin"/> Loading hiring pipeline…</div> : filtered.length ? <div className="people-table-wrap"><table className="people-table talent-table"><thead><tr><th>Candidate</th><th>Role &amp; team</th><th>Experience</th><th>Source</th><th>Next step</th><th>Stage</th><th></th></tr></thead><tbody>{filtered.map((item,index)=>{const rawStage=item.stage||item.status||'applied';const stage=rawStage==='offered'?'offer':rawStage;return <tr key={item.id || index}><td><div className="candidate-cell"><span className="candidate-avatar">{(item.candidate_name||item.name||'?').split(' ').map(x=>x[0]).join('').slice(0,2).toUpperCase()}</span><div><strong>{item.candidate_name||item.name||'Unnamed candidate'}</strong><small className="talent-contact">{item.email&&<><Mail size={11}/>{item.email}</>}{item.phone&&<><Phone size={11}/>{item.phone}</>}</small></div></div></td><td><strong>{item.position||item.job_title||'Role not specified'}</strong><small>{item.department||'Engineering'}{item.location?` · ${item.location}`:''}</small></td><td>{item.experience_years?`${item.experience_years} yrs`:'—'}</td><td>{item.source||'Direct'}</td><td>{item.interview_date?<span className="inline-date"><CalendarDays size={13}/>{new Date(item.interview_date+'T00:00:00').toLocaleDateString('en-IN',{day:'numeric',month:'short'})}</span>:'Not scheduled'}</td><td><select aria-label={`Move ${item.candidate_name||item.name||'candidate'} to stage`} className={`stage-pill stage-${stage}`} value={stage} onChange={e=>move(item,e.target.value)}>{stages.map(s=><option value={s} key={s}>{label(s)}</option>)}</select></td><td><button className="people-icon-btn" title="Remove candidate" aria-label="Remove candidate" onClick={()=>remove(item)}><X size={15}/></button></td></tr>})}</tbody></table></div> : <div className="people-empty"><Users size={22}/><strong>{items.length?'No candidates match these filters':'Your hiring pipeline is ready'}</strong><span>{items.length?'Adjust your search or stage/team filters.':'Add your first candidate to track screening, interviews, and offers.'}</span>{!items.length&&<button className="people-primary" onClick={()=>setShowForm(true)}><Plus size={15}/> Add first candidate</button>}</div>}
    </section>
    {showForm&&<div className="people-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowForm(false)}}><form className="people-modal" onSubmit={save}><div className="people-modal-head"><div><span className="people-eyebrow">TALENT ACQUISITION · NEW APPLICATION</span><h2>Add a candidate</h2></div><button type="button" className="people-icon-btn" aria-label="Close candidate form" onClick={()=>setShowForm(false)}><X size={18}/></button></div><div className="people-form-grid"><label>Candidate name<input required value={form.candidate_name} onChange={e=>setForm({...form,candidate_name:e.target.value})} placeholder="e.g. Aditi Sharma"/></label><label>Work email<input type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})} placeholder="candidate@example.com"/></label><label>Phone number<input type="tel" value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})} placeholder="+91 98765 43210"/></label><label>Role<input required value={form.position} onChange={e=>setForm({...form,position:e.target.value})} placeholder="e.g. Senior Backend Engineer"/></label><label>Team<select value={form.department} onChange={e=>setForm({...form,department:e.target.value})}><option>Engineering</option>{departments.filter(d=>d!=='Engineering').map(d=><option key={d}>{d}</option>)}{[...new Set(employees.map((e: any)=>String(e.department||'')).filter(Boolean))].filter((d: any)=>!departments.includes(d)&&d!=='Engineering').map((d: any)=><option key={d}>{d}</option>)}</select></label><label>Experience<input type="number" min="0" step="0.5" value={form.experience_years} onChange={e=>setForm({...form,experience_years:e.target.value})} placeholder="Years of experience"/></label><label>Location<input value={form.location} onChange={e=>setForm({...form,location:e.target.value})} placeholder="City or remote"/></label><label>Employment type<select value={form.employment_type} onChange={e=>setForm({...form,employment_type:e.target.value})}><option>Full time</option><option>Contract</option><option>Internship</option></select></label><label>Application source<input value={form.source} onChange={e=>setForm({...form,source:e.target.value})} placeholder="LinkedIn, referral…"/></label><label>Interview date<input type="date" value={form.interview_date} onChange={e=>setForm({...form,interview_date:e.target.value})}/></label><label className="people-field-wide">Recruiter notes<textarea rows={3} value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})} placeholder="Skills, interview feedback, or next steps"/></label></div><div className="people-modal-actions"><button type="button" className="people-secondary" onClick={()=>setShowForm(false)}>Cancel</button><button className="people-primary" disabled={saving}>{saving?<Loader2 className="spin" size={15}/>:<ArrowUpRight size={15}/>} Add to pipeline</button></div></form></div>}
  </main>
}
