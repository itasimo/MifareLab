/** @returns {Promise<{name: string, bytes: Uint8Array}[]>} */
export const readFiles = (files) => Promise.all(
    [...files].map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })),
);

/** @param {string} accept Kinds of file to offer, as in the `accept` attribute; empty for all */
export async function chooseFiles(accept) {
    const files = await new Promise((resolve) => {
        const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept });
        input.onchange = () => resolve([...input.files]);
        input.oncancel = () => resolve([]);
        input.click();
    });
    return readFiles(files);
}

/** A plain browser: enough to develop the interface without compiling Rust. */
export const web = {
    kind: 'web',
    openFiles: (extensions) => chooseFiles(extensions.map((extension) => `.${extension}`).join()),
    async saveFile(name, bytes) {
        const url = URL.createObjectURL(new Blob([bytes]));
        Object.assign(document.createElement('a'), { href: url, download: name }).click();
        URL.revokeObjectURL(url);
        return true;
    },
    onCloseRequest(mayClose) {
        const warn = (event) => mayClose() || event.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    },
    closeWindow: () => window.close(),
    /** From the print dialog a page can also be saved as PDF. */
    printPage: (html) => new Promise((resolve) => {
        const frame = Object.assign(document.createElement('iframe'), { srcdoc: html, title: 'print' });
        Object.assign(frame.style, { position: 'fixed', width: 0, height: 0, border: 0 });
        frame.onload = () => {
            frame.contentWindow.onafterprint = () => setTimeout(() => frame.remove());
            frame.contentWindow.focus();
            frame.contentWindow.print();
            resolve();
        };
        document.body.append(frame);
    }),
};
