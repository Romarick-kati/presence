import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { generateReference, generateAttendanceToken } from '../src/utils/tokens.js';

const prisma = new PrismaClient();

const addDays = (d) => { const dt = new Date(); dt.setDate(dt.getDate() + d); return dt; };

async function main() {
  console.log('Seeding database...');

  const passwordHash = await bcrypt.hash('demo1234', 12);
  const organizerHash = await bcrypt.hash('organizer1234', 12);
  const adminHash = await bcrypt.hash('admin1234', 12);

  const admin = await prisma.user.upsert({
    where: { email: 'admin@presence.app' },
    update: {},
    create: { name: 'Dr. Nkeng Fru', email: 'admin@presence.app', passwordHash: adminHash, role: 'ADMIN' },
  });

  const organizer = await prisma.user.upsert({
    where: { email: 'organizer@presence.app' },
    update: {},
    create: { name: 'Faculty of Engineering', email: 'organizer@presence.app', passwordHash: organizerHash, role: 'ORGANIZER' },
  });

  const attendeeNames = ['Aisha Bello', 'Tanwie Divine', 'Grace Mbeki', 'Samuel Okafor', 'Linda Achu', 'Chidi Umeh', 'Fatima Njoya', 'Peter Achumbe'];
  const attendees = [];
  for (let i = 0; i < attendeeNames.length; i++) {
    const email = i === 0 ? 'demo@presence.app' : `${attendeeNames[i].toLowerCase().replace(/\s+/g, '.')}@example.com`;
    const user = await prisma.user.upsert({
      where: { email },
      update: {},
      create: { name: attendeeNames[i], email, passwordHash, role: 'ATTENDEE' },
    });
    attendees.push(user);
  }

  const eventDefs = [
    {
      title: 'University Technology & Innovation Conference 2026',
      description: 'A university-wide showcase of student research, startups, and emerging technology.',
      longDescription: 'The flagship technology event of the academic year, bringing together final-year project teams, faculty researchers, and industry partners for a day of demos, talks, and networking.',
      category: 'Technology', date: addDays(6), startTime: '09:00', endTime: '17:00',
      venue: 'Great Hall, Main Campus', capacity: 300, registrationDeadline: addDays(5),
      status: 'published', contact: 'events@university.edu',
    },
    {
      title: 'Hands-on Machine Learning Bootcamp',
      description: 'A full-day practical workshop covering data preprocessing, model training, and deployment.',
      longDescription: 'A practical, laptop-required workshop for students who already know basic Python.',
      category: 'Workshop', date: addDays(12), startTime: '10:00', endTime: '16:00',
      venue: 'Computer Science Lab 2', capacity: 60, registrationDeadline: addDays(10),
      status: 'published', contact: 'cs-dept@university.edu',
    },
    {
      title: 'Engineering Career & Internship Fair',
      description: 'Meet recruiters from telecom, fintech, and infrastructure companies hiring graduates.',
      longDescription: 'Over a dozen employers set up booths for a full afternoon of networking and CV reviews.',
      category: 'Career', date: addDays(20), startTime: '12:00', endTime: '18:00',
      venue: 'Engineering Atrium', capacity: 400, registrationDeadline: addDays(18),
      status: 'published', contact: 'careers@university.edu',
    },
  ];

  const events = [];
  for (const def of eventDefs) {
    const event = await prisma.event.create({ data: { ...def, organizerId: organizer.id } });
    events.push(event);
  }

  // Register most attendees for the flagship event, check some in.
  const flagship = events[0];
  for (let i = 0; i < attendees.length; i++) {
    const registration = await prisma.registration.create({
      data: {
        userId: attendees[i].id,
        eventId: flagship.id,
        registrationReference: generateReference(),
        attendanceToken: generateAttendanceToken(),
        status: 'confirmed',
      },
    });
    if (i % 2 === 0) {
      await prisma.attendance.create({
        data: { registrationId: registration.id, eventId: flagship.id, checkedInById: organizer.id },
      });
    }
  }

  // A couple of registrations on the second event too.
  for (const user of attendees.slice(0, 3)) {
    await prisma.registration.create({
      data: {
        userId: user.id,
        eventId: events[1].id,
        registrationReference: generateReference(),
        attendanceToken: generateAttendanceToken(),
        status: 'confirmed',
      },
    });
  }

  console.log('Seed complete.');
  console.log('  Admin:      admin@presence.app / admin1234');
  console.log('  Organizer:  organizer@presence.app / organizer1234');
  console.log('  Attendee:   demo@presence.app / demo1234');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
