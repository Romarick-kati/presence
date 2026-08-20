import { prisma } from '../config/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

// This is the single most important endpoint in the system: the QR code
// only ever carries `token` — never attendee data — so this handler is the
// one place that turns a token into a verified attendance record. Every
// step in the brief's flow (find registration → verify event → verify
// status → check duplicate → record) happens here, inside one transaction,
// so two near-simultaneous scans of the same code can't both succeed.
export const checkIn = asyncHandler(async (req, res) => {
  const { token } = req.body;
  if (!token) throw ApiError.badRequest('A QR token is required.');

  const registration = await prisma.registration.findUnique({
    where: { attendanceToken: token },
    include: { event: true, user: { select: { id: true, name: true, email: true } } },
  });

  if (!registration) {
    return res.status(200).json({ result: 'invalid', message: 'Invalid or expired QR code.' });
  }
  if (registration.status !== 'confirmed') {
    return res.status(200).json({ result: 'invalid', message: 'This registration is no longer active.' });
  }
  if (registration.event.status === 'cancelled') {
    return res.status(200).json({ result: 'invalid', message: 'This event has been cancelled.' });
  }

  try {
    const attendance = await prisma.$transaction(async (tx) => {
      const already = await tx.attendance.findUnique({ where: { registrationId: registration.id } });
      if (already) {
        // Thrown to abort the transaction cleanly; caught below and turned
        // into the "duplicate" response instead of a 500.
        const err = new Error('DUPLICATE');
        err.already = already;
        throw err;
      }
      return tx.attendance.create({
        data: {
          registrationId: registration.id,
          eventId: registration.eventId,
          checkedInById: req.user?.id,
        },
      });
    });

    return res.status(201).json({
      result: 'success',
      message: 'Attendance confirmed.',
      registration,
      attendance,
      attendee: registration.user,
      event: registration.event,
    });
  } catch (err) {
    if (err.message === 'DUPLICATE') {
      return res.status(200).json({
        result: 'duplicate',
        message: 'Attendee has already checked in.',
        registration,
        attendance: err.already,
        attendee: registration.user,
        event: registration.event,
      });
    }
    throw err;
  }
});

export const eventAttendance = asyncHandler(async (req, res) => {
  const attendance = await prisma.attendance.findMany({
    where: { eventId: req.params.id },
    include: { registration: { include: { user: { select: { id: true, name: true, email: true } } } } },
    orderBy: { checkedInAt: 'desc' },
  });
  res.json({ attendance });
});
