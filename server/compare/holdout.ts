// เคสกันไว้ (holdout): real jobs that were decided, which the admin of the company chooses as an exam that whoever builds the workflow never sees. A builder is told how many there are and how many each
// way got right. Which jobs they were, their words and why one fell are given to the admin alone. Only the admin chooses: a second builder of the project can change the workflow too, and would know the exam.
import { type Db } from '../db.ts';

export const heldCount = (db: Db, project: string): number => (db.prepare('SELECT COUNT(*) AS n FROM holdout_cases WHERE project = ? AND ended_at IS NULL').get(project) as { n: number }).n;
