import type { Documents } from '~/utils/documents';

export const useDocuments = () => {
    const backend = useBackend();
    const documents = useState<Documents>('documents', () =>
        createDocuments(backend, reactive(createDocumentsState())),
    );

    return documents.value;
};
