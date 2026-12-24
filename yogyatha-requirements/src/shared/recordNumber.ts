/** A record that has not reached the shared database yet carries a temporary number such as YR-new-7F3A. */
export const provisionalNumberPrefix = 'YR-new-';

export const isProvisionalNumber = (number: string): boolean => number.startsWith(provisionalNumberPrefix);
