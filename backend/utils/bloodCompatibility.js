/**
 * Standard Red Blood Cell (RBC) recipient <- donor compatibility map.
 * Configurable in one place for clinical/policy adjustments.
 */
export const COMPATIBLE_DONOR_GROUPS = Object.freeze({
  "O-": ["O-"],
  "O+": ["O+", "O-"],
  "A-": ["A-", "O-"],
  "A+": ["A+", "A-", "O+", "O-"],
  "B-": ["B-", "O-"],
  "B+": ["B+", "B-", "O+", "O-"],
  "AB-": ["AB-", "A-", "B-", "O-"],
  "AB+": ["AB+", "AB-", "A+", "A-", "B+", "B-", "O+", "O-"],
});

export const COORDINATION_DISCLAIMER =
  "HEMO is a blood donation coordination platform only. Final medical screening, cross-matching, and transfusion safety must be verified by qualified hospital or blood bank staff.";

export function getCompatibleDonorGroups(recipientBloodGroup) {
  return COMPATIBLE_DONOR_GROUPS[recipientBloodGroup] || [];
}
