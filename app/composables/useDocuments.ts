import type { Documents } from '~/utils/documents';

export const useDocuments = () => {
    const documents = useState<Documents>('documents', () =>
        createDocuments(tauriBackend, reactive(createDocumentsState())),
    );

    return documents.value;
};
