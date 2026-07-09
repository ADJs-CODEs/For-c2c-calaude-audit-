import { TimeSlot } from "../types/schedule.types";

/**
 * Common timezone mappings for Australia, Nigeria, and India
 */
export const COMMON_TIMEZONES: Record<string, string> = {
  // Nigeria (WAT - West Africa Time, UTC+1)
  "Lagos": "Africa/Lagos",
  "Lagos, Nigeria": "Africa/Lagos",
  "Nigeria": "Africa/Lagos",
  "WAT": "Africa/Lagos",
  "West Africa Time": "Africa/Lagos",
  
  // India (IST - Indian Standard Time, UTC+5:30)
  "Mumbai": "Asia/Kolkata",
  "Delhi": "Asia/Kolkata",
  "New Delhi": "Asia/Kolkata",
  "Bangalore": "Asia/Kolkata",
  "Chennai": "Asia/Kolkata",
  "Kolkata": "Asia/Kolkata",
  "Hyderabad": "Asia/Kolkata",
  "India": "Asia/Kolkata",
  "IST": "Asia/Kolkata",
  "Indian Standard Time": "Asia/Kolkata",
  
  // Australia
  // Australian Eastern Standard Time (AEST, UTC+10) - Queensland
  "Brisbane": "Australia/Brisbane",
  "Queensland": "Australia/Brisbane",
  "AEST": "Australia/Brisbane",
  
  // Australian Eastern Summer Time (AEDT, UTC+11) - NSW, VIC, TAS, ACT
  "Sydney": "Australia/Sydney",
  "Melbourne": "Australia/Melbourne",
  "Canberra": "Australia/Sydney",
  "Hobart": "Australia/Hobart",
  "New South Wales": "Australia/Sydney",
  "Victoria": "Australia/Melbourne",
  "Tasmania": "Australia/Hobart",
  "ACT": "Australia/Sydney",
  "AEDT": "Australia/Sydney",
  
  // Australian Central Time (ACST, UTC+9:30) - SA, NT
  "Adelaide": "Australia/Adelaide",
  "Darwin": "Australia/Darwin",
  "South Australia": "Australia/Adelaide",
  "Northern Territory": "Australia/Darwin",
  "ACST": "Australia/Adelaide",
  
  // Australian Western Time (AWST, UTC+8) - WA
  "Perth": "Australia/Perth",
  "Western Australia": "Australia/Perth",
  "AWST": "Australia/Perth",
  
  // General
  "Australia": "Australia/Sydney",
};

/**
 * Normalize a timezone string to IANA format
 */
export const normalizeTimezone = (timezone: string | undefined): string => {
  if (!timezone) {
    return "UTC";
  }
  
  // Check if it's already an IANA timezone
  if (timezone.includes("/")) {
    return timezone;
  }
  
  // Look up in common mappings
  const normalized = COMMON_TIMEZONES[timezone];
  if (normalized) {
    return normalized;
  }
  
  // Try case-insensitive lookup
  const key = Object.keys(COMMON_TIMEZONES).find(
    k => k.toLowerCase() === timezone.toLowerCase()
  );
  if (key) {
    return COMMON_TIMEZONES[key];
  }
  
  // Return as-is if not found (might be valid IANA)
  return timezone;
};

/**
 * Get timezone offset in minutes
 */
export const getTimezoneOffset = (timezone: string, date?: Date): number => {
  const tz = normalizeTimezone(timezone);
  const referenceDate = date || new Date();
  
  try {
    // Get the offset for the timezone
    const utcDate = new Date(referenceDate.toLocaleString("en-US", { timeZone: "UTC" }));
    const tzDate = new Date(referenceDate.toLocaleString("en-US", { timeZone: tz }));
    return (tzDate.getTime() - utcDate.getTime()) / (1000 * 60);
  } catch {
    return 0;
  }
};

/**
 * Convert time string (HH:MM) from one timezone to another
 */
export const convertTimeBetweenTimezones = (
  time: string,
  fromTimezone: string,
  toTimezone: string,
  referenceDate?: Date
): string => {
  const [hours, minutes] = time.split(":").map(Number);
  const date = referenceDate || new Date();
  
  // Create a date object with the time in the source timezone
  const sourceTz = normalizeTimezone(fromTimezone);
  const targetTz = normalizeTimezone(toTimezone);
  
  // Get offsets in minutes
  const sourceOffset = getTimezoneOffset(sourceTz, date);
  const targetOffset = getTimezoneOffset(targetTz, date);
  
  // Calculate the time difference
  const diffMinutes = targetOffset - sourceOffset;
  
  // Convert to minutes since midnight
  const totalMinutes = hours * 60 + minutes + diffMinutes;
  
  // Handle day overflow/underflow
  let adjustedMinutes = totalMinutes % (24 * 60);
  if (adjustedMinutes < 0) {
    adjustedMinutes += 24 * 60;
  }
  
  const newHours = Math.floor(adjustedMinutes / 60);
  const newMins = adjustedMinutes % 60;
  
  return `${newHours.toString().padStart(2, "0")}:${newMins.toString().padStart(2, "0")}`;
};

/**
 * Convert time slots from coach timezone to client timezone
 */
export const convertTimeSlotsToTimezone = (
  timeSlots: TimeSlot[],
  fromTimezone: string,
  toTimezone: string,
  referenceDate?: Date
): TimeSlot[] => {
  return timeSlots.map(slot => ({
    ...slot,
    startTime: convertTimeBetweenTimezones(
      slot.startTime,
      fromTimezone,
      toTimezone,
      referenceDate
    ),
    endTime: convertTimeBetweenTimezones(
      slot.endTime,
      fromTimezone,
      toTimezone,
      referenceDate
    ),
  }));
};

/**
 * Format timezone offset for display (e.g., "+01:00", "-05:30")
 */
export const formatTimezoneOffset = (timezone: string, date?: Date): string => {
  const offsetMinutes = getTimezoneOffset(timezone, date);
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absOffset = Math.abs(offsetMinutes);
  const hours = Math.floor(absOffset / 60);
  const minutes = absOffset % 60;
  
  return `${sign}${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}`;
};

/**
 * Get timezone abbreviation
 */
export const getTimezoneAbbreviation = (timezone: string, date?: Date): string => {
  const tz = normalizeTimezone(timezone);
  const referenceDate = date || new Date();
  
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      timeZoneName: "short",
    });
    
    const parts = formatter.formatToParts(referenceDate);
    const tzPart = parts.find(p => p.type === "timeZoneName");
    return tzPart?.value || tz;
  } catch {
    return tz;
  }
};

/**
 * Get current time in a timezone
 */
export const getCurrentTimeInTimezone = (timezone: string): string => {
  const tz = normalizeTimezone(timezone);
  const now = new Date();
  
  try {
    return now.toLocaleTimeString("en-US", {
      timeZone: tz,
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return now.toTimeString().slice(0, 5);
  }
};

/**
 * Schedule with converted time slots
 */
export interface ScheduleWithConvertedTime {
  id: string;
  coachId: string;
  coachName?: string;
  coachTimezone: string;
  clientTimezone: string;
  originalTime: TimeSlot[];
  convertedTime: TimeSlot[];
  day?: string;
  date?: Date;
  isAvailable: boolean;
  timezoneOffset: string;
  timezoneAbbr: string;
}

/**
 * Convert schedule times for client viewing
 */
export const convertScheduleForClient = (
  schedule: any,
  clientTimezone: string
): ScheduleWithConvertedTime => {
  const coachTz = normalizeTimezone(schedule.timezone || "UTC");
  const clientTz = normalizeTimezone(clientTimezone);

  const originalTime = schedule.time || [];
  const convertedTime = coachTz !== clientTz
    ? convertTimeSlotsToTimezone(originalTime, coachTz, clientTz)
    : originalTime;

  // Add index numbers to time slots
  const convertedTimeWithIndices = convertedTime.map((slot: any, index: number) => ({
    ...slot,
    index: index
  }));

  return {
    id: schedule.id,
    coachId: schedule.coachId,
    coachName: schedule.coach
      ? `${schedule.coach.firstName} ${schedule.coach.lastName}`
      : undefined,
    coachTimezone: coachTz,
    clientTimezone: clientTz,
    originalTime,
    convertedTime: convertedTimeWithIndices,
    day: schedule.day,
    date: schedule.date,
    isAvailable: schedule.isAvailable,
    timezoneOffset: formatTimezoneOffset(coachTz),
    timezoneAbbr: getTimezoneAbbreviation(coachTz),
  };
};
