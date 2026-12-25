export const useQuiet = () => {
    const quiet = useState('quiet', () => false);

    const hush = () => {
        quiet.value = true;
    };

    const wake = () => {
        quiet.value = false;
    };

    return { quiet, hush, wake };
};
