import { platform } from '../platform';

/** Pages by what they are for, in the menus that show all of them. Asked for when drawing: the platform is not known before. */
export const pageGroups = () => ({ read: [...(platform.cardReader ? ['reader'] : []), 'view', 'analyze', 'structure', 'content'], compare: ['diff', 'project'], check: ['audit', 'access', 'simulate'], make: ['create', 'scripts'] });
