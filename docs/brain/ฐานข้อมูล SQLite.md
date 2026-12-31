---
ชนิด: ระบบ
---
# ฐานข้อมูล SQLite
- ใช้ node:sqlite ที่มากับ Node ไม่ต้องลงโปรแกรมฐานข้อมูลแยก ข้อมูลอยู่ในไฟล์เดียว data/dotline.db
- ตารางหลัก: users, sessions, jobs, runs, steps, approvals, eval_runs, version_reviews (คำขอตรวจเวอร์ชัน), audit_log (ใครทำอะไร), quotas (เพดานการใช้งาน), other_ai_calls (การเรียก AI ที่ไม่ใช่งาน), settings, brain_questions
- jobs = งาน · runs = แต่ละรอบที่ทำงานนั้น · steps = แต่ละขั้นในรอบ พร้อมเวลา token และเงิน
- ใช้ไปเท่าไรไม่เก็บเป็นตัวเลขแยก นับจาก jobs, steps, brain_questions และ other_ai_calls (การลองและการทดสอบ) ทุกครั้งที่ถาม (server/usage.ts) จึงไม่มีทางไม่ตรงกัน
- มี index ให้ค้นตามสถานะและเจ้าของเร็ว
- การเขียนหลายแถวที่ต้องไปด้วยกันใช้ transaction: สำเร็จทั้งหมดหรือไม่เกิดเลย
- คอลัมน์ที่เพิ่มทีหลังถูกเติมเองตอนเปิดไฟล์เก่า
- แบ่งกับไฟล์อย่างไร ดู [[ไฟล์กับ SQL]]
