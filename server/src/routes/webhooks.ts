import { Router } from "express";
import { createProjectTicketFromBotnoi } from "../controllers/ticket.controller";
import {
  createProjectConversationFromBotnoi,
  createProjectReviewFromBotnoi,
} from "../controllers/webhook.controller";
import { getBotTechnicianAvailability } from "../controllers/schedule.controller";

const router = Router();

router.post("/:projectId", createProjectTicketFromBotnoi);
router.post("/:projectId/messages", createProjectConversationFromBotnoi);
router.post("/:projectId/reviews", createProjectReviewFromBotnoi);
router.post("/:projectId/availability", getBotTechnicianAvailability);

export default router;
