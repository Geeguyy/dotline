// The owner's look into SQL, read only. There is no box to type SQL: the page can ask only for the tables below,
// and only the columns listed for each. A column added to a table later is never sent until it is listed here,
// so a password hash, a session token or a key can never come out by accident.
// The owner never sees the work of a company or who its people are, so a column is listed only when it holds an id,
// a number, a time, or a word the app itself chose (a state, a role, a model). The id of a project is chosen freely by an admin, so it is a name too:
// it is never sent, nor any column that may hold one; how many there are is in the counts. Any text a person, a project's files or
// an AI wrote stays off the list: messages, drafts, reasons, errors, names of people, projects and steps, labels.
import type { AppContext } from './context.ts';
import { Refusal } from './util.ts';

// latest: what the same table is about in the latest app, where the workflow owner sets a version live
type Table = { name: string; about: string; latest?: string; columns: string[]; order: string; links: [string, string][] };

// links: [column, table it points to]
export const TABLES: Table[] = [
  { name: 'companies', about: 'บริษัทที่ใช้แอป แพ็กเกจ และสถานะ', columns: ['id', 'name', 'package', 'status', 'lab', 'created_at', 'deleted_at'], order: 'created_at', links: [] },
  { name: 'app_ai', about: 'AI ที่แอปเปิดให้บริษัทใช้ (ยี่ห้อ ทาง model และสถานะ)', columns: ['brand', 'way', 'model', 'state', 'retire_on', 'replacement', 'changed_at'], order: 'changed_at', links: [] },
  { name: 'app_failures', about: 'ครั้งที่แอปเองพัง เมื่อไร ที่คำสั่งไหน รหัสติดตาม และของบริษัทไหน (ไม่เก็บสิ่งที่คนส่งมา)', columns: ['id', 'at', 'method', 'address', 'code', 'company_id'], order: 'id', links: [['company_id', 'companies']] },
  { name: 'live_versions', about: 'รุ่นที่งานจริงใช้ของแต่ละโปรเจกต์ ผู้ดูแลตั้งในแอปเท่านั้น', latest: 'รุ่นที่งานจริงใช้ของแต่ละโปรเจกต์ เจ้าของ workflow หรือคนที่สองตั้งในแอปเท่านั้น', columns: ['workflow', 'version', 'set_at', 'previous'], order: 'set_at', links: [['project', 'projects']] },
  { name: 'version_reviews', about: 'รุ่นที่ผู้สร้างส่งให้ผู้ดูแลตรวจ และผล (ไม่ส่งข้อความและเหตุผลออกมา)', latest: 'รุ่นที่ขอให้คนที่สองดูก่อน และผล (ไม่ส่งข้อความและเหตุผลออกมา)', columns: ['id', 'workflow', 'version', 'sent_by', 'sent_at', 'result', 'decided_by', 'decided_at'], order: 'id', links: [['project', 'projects'], ['sent_by', 'users'], ['decided_by', 'users']] },
  { name: 'audit_log', about: 'บันทึกว่าใครทำอะไรในบริษัท เพิ่มได้อย่างเดียว แก้หรือลบไม่ได้', columns: ['id', 'company_id', 'actor_id', 'action', 'at'], order: 'id', links: [['actor_id', 'users'], ['company_id', 'companies']] },
  { name: 'company_settings', about: 'ค่าตั้งของแต่ละบริษัท เช่น ยี่ห้อที่เปิด เพดานเงิน API', latest: 'ค่าตั้งของแต่ละบริษัท เช่น ยี่ห้อที่เปิด เพดานเงิน API นโยบายส่งมอบ', columns: ['company_id', 'key', 'updated_at'], order: 'updated_at', links: [['company_id', 'companies']] },
  { name: 'other_ai_calls', about: 'การเรียก AI ที่ไม่ใช่งาน: ลองข้อความเดียว รันชุดทดสอบ และถาม Brain ที่ AI ไม่ตอบ', columns: ['id', 'user_id', 'kind', 'failed', 'llm_mode', 'tokens_in', 'tokens_out', 'cost_usd', 'ms', 'created_at'], order: 'id', links: [['user_id', 'users'], ['project', 'projects']] },
  { name: 'quotas', about: 'เพดานการใช้งานต่อวันและต่อเดือน ที่ผู้ดูแลบริษัทตั้ง', columns: ['company_id', 'scope', 'per', 'max_jobs', 'max_ai_calls', 'max_tokens', 'max_api_usd', 'warn_at', 'set_by', 'set_at'], order: 'set_at', links: [['company_id', 'companies'], ['set_by', 'users']] },
  { name: 'users', about: 'คนที่เข้าแอปได้ บทบาท ยังใช้งานไหม (ไม่ส่งชื่อและรหัสผ่านที่ปิดไว้ออกมา)', columns: ['id', 'role', 'active', 'created_at'], order: 'id', links: [] },
  { name: 'sessions', about: 'การเข้าสู่ระบบ ใครเข้า เมื่อไร หมดเมื่อไร (ไม่ส่ง token ออกมา)', columns: ['user_id', 'created_at', 'expires_at'], order: 'created_at', links: [['user_id', 'users']] },
  { name: 'projects', about: 'โปรเจกต์ เจ้าของ และสถานะ', columns: ['owner_id', 'status', 'created_at', 'front_order', 'front_visible'], order: 'created_at', links: [['owner_id', 'users']] },
  { name: 'project_members', about: 'ใครอยู่โปรเจกต์ไหน ในบทบาทอะไร', columns: ['user_id', 'role'], order: 'project_id', links: [['project_id', 'projects'], ['user_id', 'users']] },
  { name: 'jobs', about: 'งานที่ user ส่งมา หนึ่งแถวต่อข้อความลูกค้า รวมงานทดลอง (trial = 1) (เก็บหลังปิดเบอร์และที่อยู่แล้ว)', columns: ['id', 'masked_count', 'state', 'created_by', 'created_at', 'updated_at', 'risk', 'risk_by', 'attempts', 'queued_at', 'sent_by', 'sent_at', 'trial', 'pinned_version'], order: 'created_at', links: [['project', 'projects'], ['created_by', 'users']] },
  { name: 'job_questions', about: 'คำถามกลับถึงลูกค้าเมื่อข้อมูลไม่ครบ และคำตอบ (ปิดเบอร์และที่อยู่แล้ว)', columns: ['id', 'job_id', 'run_id', 'position', 'answered_at'], order: 'id', links: [['job_id', 'jobs'], ['run_id', 'runs']] },
  { name: 'wishes', about: 'สิ่งที่ user อยากให้แอปทำได้มากกว่านี้ ขึ้นที่ผังของผู้สร้าง', columns: ['id', 'user_id', 'created_at'], order: 'created_at', links: [['project', 'projects'], ['user_id', 'users']] },
  { name: 'runs', about: 'แต่ละรอบที่ workflow ทำงานกับงานหนึ่ง รุ่นไหน ร่างได้อะไร ผ่านไหม', columns: ['id', 'job_id', 'round', 'version', 'llm_mode', 'state', 'passed', 'started_at', 'ended_at'], order: 'started_at', links: [['job_id', 'jobs']] },
  { name: 'steps', about: 'ทุกขั้นในแต่ละรอบ เวลา token เงิน ยี่ห้อ model และผล', columns: ['id', 'run_id', 'position', 'kind', 'ok', 'failed', 'ms', 'tokens_in', 'tokens_out', 'cost_usd', 'llm_mode', 'model', 'brand', 'effort'], order: 'id', links: [['run_id', 'runs']] },
  // ----- M1 -----
  { name: 'notices', about: 'เรื่องที่แอปพบเองขณะไม่มีใครเปิดดู และยังไม่จบ (ไม่ส่งข้อความออกมา)', columns: ['id', 'rule', 'company_id', 'user_id', 'at', 'ended_at'], order: 'id', links: [['company_id', 'companies'], ['user_id', 'users']] },
  { name: 'requests', about: 'สิ่งที่คนในบริษัทขอผู้ดูแล และผล (ไม่ส่งข้อความและเหตุผลออกมา)', columns: ['id', 'company_id', 'kind', 'asked_by', 'asked_at', 'result', 'decided_by', 'decided_at'], order: 'id', links: [['company_id', 'companies'], ['asked_by', 'users']] },
  // ----- M3 -----
  { name: 'app_grants', about: 'แอปที่เปิดให้ทั้งแผนก หรือเปิดให้คนหนึ่งใช้ใน AI ของตัวเอง (ไม่ส่งชื่อแอปและแผนกออกมา)', columns: ['id', 'company_id', 'user_id', 'door', 'set_by', 'set_at'], order: 'id', links: [['company_id', 'companies'], ['user_id', 'users']] },
  { name: 'file_slots', about: 'ที่อยู่ส่งหรือรับไฟล์ที่ใช้ได้ครั้งเดียว ใน 10 นาที (ไม่ส่งตัวที่อยู่และชื่อไฟล์ออกมา)', columns: ['key_id', 'user_id', 'way', 'job_id', 'created_at', 'expires_at', 'used_at'], order: 'created_at', links: [['key_id', 'mcp_keys'], ['user_id', 'users'], ['job_id', 'jobs']] },
  { name: 'schema_version', about: 'การเปลี่ยนฐานข้อมูลที่ทำไปแล้ว', columns: ['id', 'name', 'at'], order: 'id', links: [] },
  // ----- M2 -----
  { name: 'local_approvals', about: 'สคริปต์ในเครื่องที่เจ้าของแอปอนุญาต สำหรับเนื้อหาไหน และจบเมื่อไร', columns: ['id', 'project', 'sha256', 'runner', 'approved_by', 'approved_at', 'ended_at', 'ended_why'], order: 'id', links: [['project', 'projects'], ['approved_by', 'users']] },
  { name: 'job_tasks', about: 'ส่วนของงานยาวที่ทำในเครื่อง ทำถึงหน่วยไหน รอและทำนานเท่าไร (ไม่ส่งชื่อส่วนและสิ่งที่สคริปต์เขียนออกมา)', columns: ['id', 'job_id', 'run_id', 'seq', 'unit_from', 'unit_to', 'unit_done', 'state', 'queued_at', 'started_at', 'ended_at', 'beat_at', 'tries', 'restarts', 'stops', 'waited_ms', 'worked_ms', 'exit_code', 'bytes'], order: 'id', links: [['job_id', 'jobs'], ['run_id', 'runs']] },
  { name: 'job_events', about: 'สิ่งที่เกิดกับงานยาวตามลำดับ เริ่ม เสร็จทีละหน่วย หยุด ทำต่อ พัง ทำใหม่เฉพาะส่วน', columns: ['id', 'job_id', 'task_id', 'at', 'kind', 'user_id', 'unit', 'ms'], order: 'id', links: [['job_id', 'jobs'], ['task_id', 'job_tasks'], ['user_id', 'users']] },
  { name: 'uploads', about: 'ไฟล์ที่คนส่งมากับฟอร์ม ชนิดและขนาด (ไม่ส่งชื่อไฟล์ออกมา)', columns: ['id', 'project', 'user_id', 'job_id', 'kind', 'bytes', 'created_at'], order: 'created_at', links: [['project', 'projects'], ['user_id', 'users'], ['job_id', 'jobs']] },
  // ----- M4 -----
  { name: 'batches', about: 'งานชุด: หลายแถวของแอปหนึ่ง ใครส่ง ใช้รุ่นไหน หยุดอยู่ไหม (ไม่ส่งชื่อชุดออกมา)', columns: ['id', 'user_id', 'release', 'state', 'created_at', 'updated_at'], order: 'created_at', links: [['user_id', 'users']] },
  { name: 'batch_rows', about: 'แถวของงานชุด หนึ่งแถวเป็นหนึ่งงาน ทำกี่ครั้ง (ไม่ส่งสิ่งที่กรอกออกมา)', columns: ['batch_id', 'n', 'state', 'release', 'job_id', 'tries', 'updated_at'], order: 'updated_at', links: [['batch_id', 'batches'], ['job_id', 'jobs']] },
  { name: 'batch_events', about: 'สิ่งที่คนกดกับงานชุด เริ่ม หยุด ทำใหม่ ผ่าน', columns: ['id', 'batch_id', 'at', 'kind', 'user_id'], order: 'id', links: [['batch_id', 'batches'], ['user_id', 'users']] },
  { name: 'connectors', about: 'ระบบของบริษัทที่ workflow อ่านได้ ชนิดไหน เปิดอยู่ไหม (ไม่ส่งชื่อ ที่อยู่ และรหัสออกมา)', columns: ['id', 'company_id', 'kind', 'state', 'key_since', 'made_at', 'updated_at'], order: 'id', links: [] },
  { name: 'connector_calls', about: 'ทุกครั้งที่อ่านระบบของบริษัท นานเท่าไร จบอย่างไร (ไม่ส่งสิ่งที่ถามและคำตอบ)', columns: ['id', 'connector_id', 'job_id', 'sort', 'ms', 'result', 'at'], order: 'id', links: [['connector_id', 'connectors'], ['job_id', 'jobs']] },
  { name: 'allowed_hosts', about: 'เครื่องในเครือข่ายที่เจ้าของแอปอนุญาตให้อ่าน', columns: ['company_id', 'host', 'allowed_by', 'at', 'ended_at'], order: 'at', links: [['allowed_by', 'users']] },
  { name: 'tool_tries', about: 'ทุกครั้งที่คนทำ workflow ลอง tool (ไม่ส่งสิ่งที่ใส่และผลออกมา)', columns: ['id', 'user_id', 'at', 'ok', 'ms'], order: 'id', links: [['user_id', 'users']] },
  { name: 'schedules', about: 'งานที่เริ่มตามเวลา วันไหน กี่โมง (ไม่ส่งสิ่งที่กรอกออกมา)', columns: ['days', 'at_time', 'state', 'next_at', 'set_by', 'set_at'], order: 'set_at', links: [['set_by', 'users']] },
  { name: 'schedule_starts', about: 'ทุกครั้งที่ถึงเวลา เริ่มตรงเวลา ช้า หรือไม่ได้เริ่ม', columns: ['id', 'due_at', 'began_at', 'job_id', 'result'], order: 'id', links: [['job_id', 'jobs']] },
  // ----- M5: no case, answer, note or reason ever; an id of a job held back would tell a builder nothing here, but it is left out all the same -----
  { name: 'compare_runs', about: 'การเทียบผล ใครกด เมื่อไร เสร็จไหม', columns: ['id', 'kind', 'state', 'run_by', 'run_at', 'ended_at'], order: 'run_at', links: [['project', 'projects'], ['run_by', 'users']] },
  { name: 'app_agent_versions', about: 'รุ่นของ agent ของแอปที่รับเข้ามา รุ่น 1 มากับโค้ด (คำสั่งอ่านที่หน้า Agent ของแอป)', columns: ['agent', 'version', 'contract', 'model', 'effort', 'made', 'taken_by', 'taken_at'], order: 'taken_at', links: [['taken_by', 'users']] },
  { name: 'app_agent_sets', about: 'ชุดของ agent ของแอป ตัวไหนใช้รุ่นไหน ใช้ชุดเดียวทั้งแอป (ชุด 1 มากับโค้ด)', columns: ['version', 'what', 'made_by', 'made_at'], order: 'version', links: [['made_by', 'users']] },
  { name: 'app_agent_set_uses', about: 'ชุดไหนเริ่มใช้เมื่อไร แถวล่าสุดคือชุดที่ใช้อยู่', columns: ['id', 'version', 'back', 'moved', 'by_user', 'at'], order: 'id', links: [['by_user', 'users']] },
  { name: 'app_agent_set_draft', about: 'ร่างของชุดที่ยังไม่ได้ใช้ มีได้แถวเดียว', columns: ['id', 'what', 'base', 'by_user', 'at'], order: 'id', links: [['by_user', 'users']] },
  { name: 'app_agent_stops', about: 'การหยุดรุ่นของ agent ของแอปทันที และเลิกหยุด (เหตุผลอ่านที่หน้าของ agent)', columns: ['id', 'agent', 'version', 'stopped', 'by_user', 'at'], order: 'id', links: [['by_user', 'users']] },
  { name: 'company_agents', about: 'agent ของแอปที่ผู้ดูแลของแต่ละบริษัทเปิดหรือปิด (ไม่ส่งรายชื่อคนออกมา)', columns: ['company_id', 'agent', 'is_on', 'changed_by', 'changed_at'], order: 'changed_at', links: [['company_id', 'companies'], ['changed_by', 'users']] },
  { name: 'app_agent_calls', about: 'ทุกครั้งที่ agent ของแอปถูกเรียก รุ่นไหน ของบริษัทไหน ได้คำตอบไหม token และเงิน (ไม่เก็บคำถามและคำตอบ)', columns: ['id', 'agent', 'version', 'company_id', 'at', 'mode', 'model', 'ok', 'tokens_in', 'tokens_out', 'cost_usd', 'ms'], order: 'id', links: [['company_id', 'companies']] },
  { name: 'app_agent_measures', about: 'การวัดผล agent ของแอป ใครกด เมื่อไร เสร็จไหม', columns: ['id', 'agent', 'state', 'run_by', 'run_at', 'ended_at'], order: 'run_at', links: [['run_by', 'users']] },
  { name: 'app_agent_measure_cells', about: 'หนึ่งคำตอบในการวัดผล agent ของแอป รุ่นไหน ถูกไหม และเงิน', columns: ['id', 'measure_id', 'case_id', 'version', 'round', 'verdict', 'mode', 'model', 'cost_usd', 'ms', 'at'], order: 'id', links: [['measure_id', 'app_agent_measures']] },
  { name: 'app_subagents', about: 'ผู้ช่วยในทีมของ Architect ที่รับเข้ามาหรือเจ้าของแอปเขียนเอง (คำสั่งอ่านที่หน้าของ agent)', columns: ['agent', 'version', 'slots', 'model', 'effort', 'made', 'taken_by', 'taken_at'], order: 'taken_at', links: [['taken_by', 'users']] },
  { name: 'company_reads_notes', about: 'บริษัทไหนยอมให้ทีมของ Architect อ่านเนื้อหาในโน้ต ใครกด เมื่อไร', columns: ['company_id', 'by_user', 'at'], order: 'at', links: [['company_id', 'companies'], ['by_user', 'users']] },
  { name: 'app_agent_tries', about: 'การลอง agent ของแอปใน Playground ใครกด เมื่อไร แอปลบเองเมื่อครบ 30 วัน (สิ่งที่ใส่และผลอ่านที่หน้า Playground)', columns: ['id', 'agent', 'versions', 'way', 'by_user', 'at'], order: 'at', links: [['by_user', 'users']] },
  { name: 'app_agent_try_turns', about: 'หนึ่งคำตอบใน Playground รุ่นไหน ได้ผลไหม token และเงิน ลบพร้อมการลองนั้น', columns: ['id', 'try_id', 'version', 'turn', 'state', 'mode', 'model', 'calls', 'tokens_in', 'tokens_out', 'cost_usd', 'ms', 'at'], order: 'id', links: [['try_id', 'app_agent_tries']] },
  { name: 'app_agent_cases', about: 'ข้อสอบของ agent ของแอปที่เก็บจาก Playground ใครเก็บ เมื่อไร เอาออกเมื่อไร', columns: ['id', 'agent', 'kept_by', 'kept_at', 'gone_at'], order: 'kept_at', links: [['kept_by', 'users']] },
  { name: 'compare_cells', about: 'หนึ่งคำตอบในการเทียบ ผล token เงิน และตัวตรวจ (ไม่ส่งเคส คำตอบ และเหตุผลออกมา)', columns: ['id', 'run_id', 'held', 'arm', 'round', 'verdict', 'llm_mode', 'model', 'judge', 'calls', 'tokens_in', 'tokens_out', 'cost_usd', 'ms', 'at'], order: 'id', links: [['run_id', 'compare_runs']] },
  { name: 'holdout_cases', about: 'เคสที่ผู้ดูแลกันไว้ไม่ให้คนสร้างเห็น (ส่งออกมาแค่ว่ามี)', columns: ['id', 'chosen_by', 'chosen_at', 'ended_at'], order: 'id', links: [['project', 'projects'], ['chosen_by', 'users']] },
  { name: 'important_marks', about: 'ใครตั้ง เอาออก เลิกใช้ หรือแก้เคสสำคัญ เมื่อไร เพิ่มได้อย่างเดียว (ไม่ส่งชื่อเคส สิ่งที่ถาม และเหตุผลออกมา)', columns: ['id', 'what', 'by_user', 'at'], order: 'id', links: [['by_user', 'users']] },
  // ----- M6 -----
  { name: 'lab_marks', about: 'ผ่านหรือไม่ผ่านของแต่ละข้อในรายการเทสของบริษัททดลอง', columns: ['line', 'passed', 'matter', 'app', 'by_id', 'at'], order: 'at', links: [['by_id', 'users']] },
  { name: 'app_starts', about: 'ทุกครั้งที่เปิดแอป เมื่อไร และเป็นรุ่นไหน', columns: ['id', 'at', 'version', 'code'], order: 'id', links: [] },
  { name: 'trouble_marks', about: 'เรื่องที่เจ้าของแอปบอกว่าแก้แล้ว', columns: ['key', 'at', 'by_id'], order: 'at', links: [['by_id', 'users']] },
  { name: 'backups', about: 'สำเนาข้อมูลที่ทำไว้ ขนาด และผลซ้อมกู้', columns: ['id', 'at', 'kind', 'app', 'result', 'files', 'bytes', 'rows_kept', 'ms', 'rehearsed_at', 'rehearsed_ok', 'gone_at'], order: 'at', links: [['by_id', 'users']] },
  { name: 'matters', about: 'เรื่องที่มีคนบอกว่าต้องแก้ จากการเทสและจากคนใช้ (ไม่ส่งข้อความออกมา)', columns: ['id', 'kind', 'company_id', 'line', 'role', 'app', 'at', 'state', 'state_at', 'answered_at'], order: 'at', links: [['company_id', 'companies'], ['by_id', 'users'], ['answered_by', 'users']] },
  { name: 'note_proposals', about: 'สิ่งที่ AI หรือคนเสนอให้แก้ในโน้ต และใครตัดสิน (ไม่ส่งข้อความออกมา)', columns: ['id', 'rule', 'llm_mode', 'model', 'made_by', 'made_at', 'state', 'sent_at', 'decided_by', 'decided_at'], order: 'id', links: [['project', 'projects'], ['made_by', 'users'], ['decided_by', 'users']] },
  { name: 'reason_groups', about: 'เหตุผลที่ส่งแก้ ที่ให้ AI จัดกลุ่มไว้ (ไม่ส่งข้อความออกมา)', columns: ['id', 'lines', 'llm_mode', 'model', 'cost_usd', 'made_by', 'made_at'], order: 'id', links: [['project', 'projects'], ['made_by', 'users']] },
  // -----
  { name: 'approvals', about: 'คำตัดสินของคน ผ่านหรือส่งกลับ พร้อมเหตุผล', columns: ['id', 'job_id', 'run_id', 'decision', 'ai_checked', 'decided_by', 'decided_at'], order: 'id', links: [['job_id', 'jobs'], ['run_id', 'runs'], ['decided_by', 'users']] },
  { name: 'eval_runs', about: 'ผลชุดทดสอบของแต่ละรุ่น', columns: ['id', 'workflow', 'version', 'llm_mode', 'passed', 'run_by', 'run_at', 'ms'], order: 'run_at', links: [['run_by', 'users']] },
  { name: 'brain_questions', about: 'คำถามถึง Brain และรอบฝึก ถามอะไร ตอบอะไร อ้างโน้ตไหน ใช้เงินเท่าไร', columns: ['id', 'user_id', 'kind', 'found', 'model', 'brand', 'effort', 'llm_mode', 'ms', 'cost_usd', 'created_at'], order: 'created_at', links: [['user_id', 'users']] },
  { name: 'mcp_keys', about: 'รหัสให้ AI ภายนอกอ่าน Brain ของใคร หมดเมื่อไร ยกเลิกแล้วไหม (ไม่ส่งตัวรหัสออกมา)', latest: 'รหัสที่แต่ละคนให้ AI ของตัวเองใช้ หมดเมื่อไร ยกเลิกแล้วไหม (ไม่ส่งตัวรหัสและชื่อแอปออกมา)', columns: ['id', 'user_id', 'created_by', 'created_at', 'expires_at', 'revoked_at', 'last_used_at'], order: 'created_at', links: [['user_id', 'users']] },
  { name: 'mcp_calls', about: 'ทุกครั้งที่ AI ภายนอกอ่าน Brain ใช้รหัสไหน ค้นอะไร', latest: 'ทุกครั้งที่ AI ของผู้ใช้เรียกแอป ใช้รหัสไหน นานเท่าไร และจบอย่างไร', columns: ['id', 'key_id', 'user_id', 'ok', 'result', 'rule', 'ms', 'job_id', 'created_at'], order: 'id', links: [['key_id', 'mcp_keys'], ['user_id', 'users']] },
  { name: 'api_money', about: 'เงินที่กันไว้และใช้จริงทาง API ต่อครั้ง', columns: ['id', 'route', 'model', 'held_usd', 'usd', 'state', 'created_at', 'settled_at'], order: 'id', links: [] },
  { name: 'settings', about: 'ค่าตั้งของบริษัท เช่น ยี่ห้อที่เปิด เพดานเงิน API', columns: ['key', 'updated_by', 'updated_at'], order: 'updated_at', links: [['updated_by', 'users']] },
  { name: 'plan_switches', about: 'ขั้นหรือ workflow ในผังที่ตั้งว่าไม่ทำ', columns: ['target', 'off', 'changed_by', 'changed_at'], order: 'changed_at', links: [['project', 'projects'], ['changed_by', 'users']] },
];

const LONG = 240; // a long text shows its start; the full text is on the page that owns it (a job, a question)

const aboutOf = (context: AppContext, t: Table): string => (context.config.latest && t.latest) || t.about;

/** the latest 20 rows of one table, only its listed columns */
export function latestRows(context: AppContext, name: string) {
  const table = TABLES.find((t) => t.name === name);
  if (!table) throw new Refusal('ไม่มีตารางนี้ให้ดู', 404);
  const rows = context.db.prepare(`SELECT ${table.columns.join(', ')} FROM ${table.name} ORDER BY ${table.order} DESC LIMIT 20`).all() as Record<string, unknown>[];
  return {
    name: table.name, about: aboutOf(context, table), columns: table.columns,
    rows: rows.map((r) => Object.fromEntries(table.columns.map((c) => [c, typeof r[c] === 'string' && (r[c] as string).length > LONG ? `${(r[c] as string).slice(0, LONG)}…` : r[c]]))),
  };
}
