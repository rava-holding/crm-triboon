/** متناسب با عرض فهرست، حتی وقتی پنل امتیازدهی باز است. */
const columns = "@3xl:grid-cols-[2rem_minmax(0,1.25fr)_3.25rem_minmax(0,1.15fr)_minmax(0,1fr)_7rem_2rem]";

export const discoverySupplierRowGridClass =
  `grid grid-cols-[2rem_minmax(0,1fr)_2.75rem_2rem] items-center gap-x-2 gap-y-3 px-2.5 py-3 @3xl:gap-x-4 @3xl:px-4 ${columns}`;

export const discoverySupplierRowHeaderClass =
  `hidden items-center gap-x-4 px-4 py-1 text-[11px] font-extrabold text-mist @3xl:grid ${columns}`;
