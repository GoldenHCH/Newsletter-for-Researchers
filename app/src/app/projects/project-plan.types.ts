import { plusNoticePlaces } from './project-plan.constants';

export type PlusNoticePlace = (typeof plusNoticePlaces)[keyof typeof plusNoticePlaces];
