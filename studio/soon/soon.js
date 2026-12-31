// The old addresses /soon/<area> open no page of their own any more: they lead to the page that exists now, or else to the project's home.
import { url } from '../router.js';

const PAGE = { workflow: 'workflow', playground: 'playground', testing: 'testing', brain: 'brain', skills: 'skills', runs: 'runs' };
export const soonTarget = (company, project, area, home) => (area === 'workflow' ? url.wf(company, project) : url.page(company, project, PAGE[area] ?? home));
