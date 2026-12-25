import type { Backend } from '~/utils/backend';

export const useBackend = () => useState<Backend>('backend', () => tauriBackend).value;
