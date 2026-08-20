import { prisma } from '../config/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { generateReference, generateAttendanceToken } from '../utils/tokens.js';

export const rsvpToEvent = asyncHandler(async (req, res) => {
  const eventId = req.params.id;
  const userId = req.user.id;

  const event = await prisma.event.findUnique({ where: { id: eventId } });
  if (!event) throw ApiError.notFound('Event not found.');
  if (event.status !== 'published') throw ApiError.badRequest('This event is not open for registration.');
  if (new Date(event.registrationDeadline) < new Date()) throw ApiError.badRequest('Registration for this event has closed.');

  const existing = await prisma.registration.findUnique({
    where: { userId_eventId: { userId, eventId } },
  });
  if (existing && existing.status === 'confirmed') {
    throw ApiError.conflict('You are already registered for this event.');
  }

  // Transaction: re-check capacity and create the registration atomically so
  // two simultaneous RSVPs can't both slip in past a full event (the same
  // race-condition concern the brief calls out for duplicate check-ins).
  const registration = await prisma.$transaction(async (tx) => {
    const confirmedCount = await tx.registration.count({ where: { eventId, status: 'confirmed' } });
    if (confirmedCount >= event.capacity) {
      throw ApiError.badRequest('This event has reached full capacity.');
    }
    return tx.registration.create({
      data: {
        userId,
        eventId,
        registrationReference: generateReference(),
        attendanceToken: generateAttendanceToken(),
        status: 'confirmed',
      },
    });
  });

  res.status(201).json({ registration });
});

export const cancelRsvp = asyncHandler(async (req, res) => {
  const registration = await prisma.registration.findUnique({ where: { id: req.params.registrationId } });
  if (!registration) throw ApiError.notFound('Registration not found.');
  const isOwner = registration.userId === req.user.id;
  const isStaff = ['ADMIN', 'ORGANIZER'].includes(req.user.role);
  if (!isOwner && !isStaff) throw ApiError.forbidden();

  await prisma.registration.update({ where: { id: registration.id }, data: { status: 'cancelled' } });
  res.json({ message: 'Registration cancelled.' });
});

export const eventAttendees = asyncHandler(async (req, res) => {
  const eventId = req.params.id;
  const registrations = await prisma.registration.findMany({
    where: { eventId },
    include: { user: { select: { id: true, name: true, email: true } }, attendance: true },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ attendees: registrations });
});

export const myRegistrations = asyncHandler(async (req, res) => {
  const registrations = await prisma.registration.findMany({
    where: { userId: req.user.id, status: 'confirmed' },
    include: { event: true, attendance: true },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ registrations });
});

export const getRegistration = asyncHandler(async (req, res) => {
  const registration = await prisma.registration.findUnique({
    where: { id: req.params.registrationId },
    include: { event: true, attendance: true, user: { select: { id: true, name: true, email: true } } },
  });
  if (!registration) throw ApiError.notFound('Registration not found.');
  const isOwner = registration.userId === req.user.id;
  const isStaff = ['ADMIN', 'ORGANIZER'].includes(req.user.role);
  if (!isOwner && !isStaff) throw ApiError.forbidden();
  res.json({ registration });
});

// Organizer manually marks an attendee present without a QR scan (e.g. a
// forgotten phone at the door) — goes through the same duplicate guard.
export const manualCheckIn = asyncHandler(async (req, res) => {
  const registration = await prisma.registration.findUnique({ where: { id: req.params.registrationId } });
  if (!registration) throw ApiError.notFound('Registration not found.');

  const existing = await prisma.attendance.findUnique({ where: { registrationId: registration.id } });
  if (existing) throw ApiError.conflict('Attendee has already checked in.');

  const attendance = await prisma.attendance.create({
    data: { registrationId: registration.id, eventId: registration.eventId, checkedInById: req.user.id },
  });
  res.status(201).json({ attendance });
});
