import { prisma } from '../config/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { eventValidators } from '../validators/validators.js';

// Public: only published events, with computed remaining-capacity so the
// frontend never has to trust a client-side capacity count.
export const listPublicEvents = asyncHandler(async (req, res) => {
  const { category, q } = req.query;
  const events = await prisma.event.findMany({
    where: {
      status: 'published',
      ...(category && category !== 'All' ? { category } : {}),
      ...(q ? { title: { contains: q, mode: 'insensitive' } } : {}),
    },
    orderBy: { date: 'asc' },
    include: { _count: { select: { registrations: { where: { status: 'confirmed' } } } } },
  });
  res.json({ events: events.map(withRemaining) });
});

// Admin/organizer: every event regardless of status.
export const listAdminEvents = asyncHandler(async (req, res) => {
  const events = await prisma.event.findMany({
    orderBy: { date: 'asc' },
    include: {
      _count: {
        select: {
          registrations: { where: { status: 'confirmed' } },
        },
      },
    },
  });
  // Attendance isn't a direct relation count filterable in the same include
  // (it's keyed off registration, not event, for the uniqueness guarantee),
  // so check-in counts are fetched in one grouped query and merged in.
  const checkIns = await prisma.attendance.groupBy({ by: ['eventId'], _count: { _all: true } });
  const checkInMap = Object.fromEntries(checkIns.map((c) => [c.eventId, c._count._all]));
  res.json({ events: events.map((e) => ({ ...withRemaining(e), checkedIn: checkInMap[e.id] || 0 })) });
});

export const getEvent = asyncHandler(async (req, res) => {
  const event = await prisma.event.findUnique({
    where: { id: req.params.id },
    include: {
      organizer: { select: { id: true, name: true } },
      _count: { select: { registrations: { where: { status: 'confirmed' } } } },
    },
  });
  if (!event) throw ApiError.notFound('Event not found.');
  res.json({ event: withRemaining(event) });
});

export const createEvent = asyncHandler(async (req, res) => {
  eventValidators.upsert(req.body);
  const data = pickEventFields(req.body);
  const event = await prisma.event.create({
    data: { ...data, organizerId: req.user.id },
  });
  res.status(201).json({ event });
});

export const updateEvent = asyncHandler(async (req, res) => {
  const existing = await prisma.event.findUnique({ where: { id: req.params.id } });
  if (!existing) throw ApiError.notFound('Event not found.');
  if (req.user.role === 'ORGANIZER' && existing.organizerId !== req.user.id) {
    throw ApiError.forbidden('You can only edit events you organize.');
  }
  eventValidators.upsert({ ...existing, ...req.body });
  const data = pickEventFields(req.body, true);
  const event = await prisma.event.update({ where: { id: req.params.id }, data });
  res.json({ event });
});

export const deleteEvent = asyncHandler(async (req, res) => {
  const existing = await prisma.event.findUnique({ where: { id: req.params.id } });
  if (!existing) throw ApiError.notFound('Event not found.');
  if (req.user.role === 'ORGANIZER' && existing.organizerId !== req.user.id) {
    throw ApiError.forbidden('You can only delete events you organize.');
  }
  await prisma.event.delete({ where: { id: req.params.id } });
  res.status(204).end();
});

export const eventStatistics = asyncHandler(async (req, res) => {
  const eventId = req.params.id;
  const event = await prisma.event.findUnique({ where: { id: eventId } });
  if (!event) throw ApiError.notFound('Event not found.');

  const [registered, checkedIn] = await Promise.all([
    prisma.registration.count({ where: { eventId, status: 'confirmed' } }),
    prisma.attendance.count({ where: { eventId } }),
  ]);

  res.json({
    registered,
    checkedIn,
    notCheckedIn: registered - checkedIn,
    capacity: event.capacity,
    capacityUtilization: event.capacity ? Math.round((registered / event.capacity) * 100) : 0,
    attendanceRate: registered ? Math.round((checkedIn / registered) * 100) : 0,
  });
});

function withRemaining(event) {
  const confirmed = event._count?.registrations ?? 0;
  const { _count, ...rest } = event;
  return { ...rest, registered: confirmed, remaining: Math.max(event.capacity - confirmed, 0) };
}

function pickEventFields(body, partial = false) {
  const fields = [
    'title', 'description', 'longDescription', 'image', 'category', 'date', 'startTime',
    'endTime', 'venue', 'capacity', 'registrationDeadline', 'status', 'contact',
  ];
  const data = {};
  for (const f of fields) {
    if (body[f] === undefined) {
      if (partial) continue;
    } else {
      data[f] = body[f];
    }
  }
  if (data.capacity !== undefined) data.capacity = Number(data.capacity);
  if (data.date) data.date = new Date(data.date);
  if (data.registrationDeadline) data.registrationDeadline = new Date(data.registrationDeadline);
  return data;
}
