import ClientAvailability from "./src/models/v1/client-availability.model";
import { DayOfWeek, SessionType } from "./src/utils/enum";
import handleCreateClientAvailability from "./src/services/client-availability.service";
import User from "./src/models/v1/user.model";
import Session from "./src/models/v1/session.model";
import handleBookSession from "./src/services/schedule.service";

// Test data
const testDate = new Date('2026-04-17'); // Friday
const testClient = {
  id: '123e4567-e89b-12d3-a456-426614174000',
  firstName: 'John',
  lastName: 'Doe',
  email: 'john.doe@example.com'
};

// Test the create availability function
async function testCreateAvailability() {
  try {
    // Create test client
    const client = await User.create(testClient);

    // Create availability with date
    const availabilityData = {
      date: testDate,
      timezone: 'America/New_York',
      startTime: '09:00',
      endTime: '17:00',
      sessionType: 'career_consultation' as SessionType,
      notes: 'Test availability'
    };

    const availability = await handleCreateClientAvailability(
      availabilityData,
      client.id,
      'http://localhost:3000'
    );

    console.log('Availability created successfully:');
    console.log('ID:', availability.id);
    console.log('Date:', availability.date);
    console.log('Day:', availability.day);
    console.log('Timezone:', availability.timezone);
    console.log('Time:', availability.startTime, '-', availability.endTime);
    console.log('Session Type:', availability.sessionType);
    console.log('Notes:', availability.notes);
    console.log('Client ID:', availability.clientId);

    // Clean up
    await availability.destroy();
    await client.destroy();

} catch (error: unknown) {
  console.error('Test failed:', error instanceof Error ? error.message : 'Unknown error');
}
}

// Test the new endpoint
async function testMySessionsEndpoint() {
  try {
    // Create test client
    const client = await User.create(testClient);

// Create some test sessions
const sessionTypes = ['screening_preparation', 'interview_panel', 'career_consultation'];
const sessionPromises = [];

for (let i = 0; i < 5; i++) {
  const sessionType = sessionTypes[i % 3] as SessionType;
  const bookingData = {
    sessionType,
    coachId: '123e4567-e89b-12d3-a456-426614174001',
    scheduleId: '123e4567-e89b-12d3-a456-426614174002',
    description: `Test ${sessionType} session ${i + 1}`
  };

  sessionPromises.push(handleBookSession(client.id, bookingData, 'http://localhost:3000'));
}

    const sessions = await Promise.all(sessionPromises);

    console.log('Sessions created successfully:');
    sessions.forEach((session, index) => {
      console.log(`Session ${index + 1}:`);
      console.log('ID:', session.id);
      console.log('Session Type:', session.sessionType);
      console.log('Client:', session.client?.firstName, session.client?.lastName);
      console.log('Coach:', session.coach?.firstName, session.coach?.lastName);
      console.log('---');
    });

    // Clean up
    await Promise.all(sessions.map(s => s.destroy()));
    await client.destroy();

} catch (error: unknown) {
  console.error('Test failed:', error instanceof Error ? error.message : 'Unknown error');
}
}

// Run tests
testCreateAvailability();
testMySessionsEndpoint();