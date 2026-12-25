/** The bar on top of a page: what the page is for on the left, its actions on the right. On a phone there is room only for these. */
export const ActionBar = ({ text, children, ...props }) => (
    <div className="bar flex h-12 shrink-0 items-center gap-3 border-b border-line px-5" {...props}>
        <span className="min-w-0 flex-1 truncate text-muted max-phone:hidden low:invisible" title={text}>{text}</span>
        {children}
    </div>
);
