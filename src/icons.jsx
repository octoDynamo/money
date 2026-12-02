// Minimal SF Symbols–style line icons (24×24, stroke uses currentColor).
const Icon = ({ children, size = 24, ...rest }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>{children}</svg>
)

export const HomeIcon = (p) => <Icon {...p}><path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" /></Icon>
export const ChartIcon = (p) => <Icon {...p}><path d="M5 20V12M10 20V6M15 20v-9M20 20V9" /></Icon>
export const PlusIcon = (p) => <Icon strokeWidth="2.4" {...p}><path d="M12 5v14M5 12h14" /></Icon>
export const BankIcon = (p) => <Icon {...p}><path d="M3.5 9.5 12 4.5l8.5 5M5.5 10v7M10 10v7M14 10v7M18.5 10v7M3.5 19.5h17" /></Icon>
export const CashIcon = (p) => <Icon {...p}><rect x="3" y="6.5" width="18" height="11" rx="2" /><circle cx="12" cy="12" r="2.4" /></Icon>
export const SavingsIcon = (p) => <Icon {...p}><path d="M5 11a7 6 0 0 1 13.4-2.3L21 8l-.6 3.4a6 6 0 0 1-2.4 4V19h-3v-2h-4v2H8v-3.2A6 6 0 0 1 5 11zM12 8h3" /></Icon>
export const TransferIcon = (p) => <Icon {...p}><path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" /></Icon>
export const IncomeIcon = (p) => <Icon {...p}><path d="M12 4v14M6 12.5 12 18.5l6-6" /></Icon>
export const ChevronLeft = (p) => <Icon {...p}><path d="M15 5l-7 7 7 7" /></Icon>
export const ChevronRight = (p) => <Icon {...p}><path d="M9 5l7 7-7 7" /></Icon>
