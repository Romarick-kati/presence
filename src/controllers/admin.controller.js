import { prisma } from '../config/prisma.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { publicUser } from '../services/token.service.js';

export const dashboard = asyncHandler(async (req, res) => {
  const now = new Date();
  const [totalEvents, upcomingEvents, totalRegistrations, totalCheckedIn] = await Promise.all([
    prisma.event.count(),
    prisma.event.count({ where: { status: 'published', date: { gte: now } } }),
    prisma.registration.count({ where: { status: 'confirmed' } }),
    prisma.attendance.count(),
  ]);

  res.json({
    totalEvents,
    upcomingEvents,
    totalRegistrations,
    totalCheckedIn,
    pendingRsvps: totalRegistrations - totalCheckedIn,
    attendanceRate: totalRegistrations ? Math.round((totalCheckedIn / totalRegistrations) * 100) : 0,
  });
});

export const listUsers = asyncHandler(async (req, res) => {
  const users = await prisma.user.findMany({ orderBy: { createdAt: 'desc' } });
  res.json({ users: users.map(publicUser) });
});

// Cross-event attendance report — backs the Reports page, which needs every
// registration regardless of which event it belongs to, with the event and
// attendee already joined in so the frontend doesn't have to stitch N calls
// together itself.
export const allRegistrations = asyncHandler(async (req, res) => {
  const { eventId } = req.query;
  const registrations = await prisma.registration.findMany({
    where: eventId ? { eventId } : undefined,
    include: {
      user: { select: { id: true, name: true, email: true } },
      event: { select: { id: true, title: true } },
      attendance: true,
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ registrations });
});
