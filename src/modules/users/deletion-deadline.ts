/** The privacy policy promises to erase the data within 30 days of the request. */
export const DELETION_DAYS = 30;
export const deletionDeadline = (requestedAt: Date) =>
  new Date(requestedAt.getTime() + DELETION_DAYS * 86400000);
