import { Router } from "express";
import rateLimit from "express-rate-limit";
import {
  createProject,
  createProjectTechnician,
  deleteProject,
  deleteProjectTechnician,
  generateProjectQuestions,
  getProjectById,
  getProjectReviews,
  createProjectReview,
  getProjectSummary,
  getProjectTicketMessages,
  getProjectConversations,
  getProjects,
  getProjectTechnicians,
  getProjectTickets,
  rotateProjectWebhookSecret,
  updateProject,
  updateProjectTechnician,
  updateProjectTicket,
  createProjectTicket,
} from "../controllers/project.controller";
import { getProjectTechnicianAvailability } from "../controllers/schedule.controller";
import { authRequired } from "../middleware/auth";
import { configureLineChannel, sendLineTextMessage } from "../controllers/line.controller";

const router = Router();

const aiQuestionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 นาที
  max: 15, // สูงสุด 15 ครั้งต่อ IP เพื่อคุมต้นทุน LLM
  message: { success: false, error: "สร้างคำถามด้วย AI บ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่" },
  standardHeaders: true,
  legacyHeaders: false,
});

router.use(authRequired);

router.get("/", getProjects);
router.post("/", createProject);
router.post("/generate-questions", aiQuestionLimiter, generateProjectQuestions);
router.get("/:projectId", getProjectById);
router.patch("/:projectId", updateProject);
router.delete("/:projectId", deleteProject);
router.get("/:projectId/summary", getProjectSummary);
router.post("/:projectId/webhook-secret", rotateProjectWebhookSecret);
router.put("/:projectId/line-channel", configureLineChannel);
router.post("/:projectId/line/messages", sendLineTextMessage);
router.get("/:projectId/tickets", getProjectTickets);
router.post("/:projectId/tickets", createProjectTicket);
router.get("/:projectId/conversations", getProjectConversations);
router.get("/:projectId/tickets/:ticketId/messages", getProjectTicketMessages);
router.patch("/:projectId/tickets/:ticketId", updateProjectTicket);
router.get("/:projectId/technicians/availability", getProjectTechnicianAvailability);
router.get("/:projectId/technicians", getProjectTechnicians);
router.post("/:projectId/technicians", createProjectTechnician);
router.patch("/:projectId/technicians/:technicianId", updateProjectTechnician);
router.delete("/:projectId/technicians/:technicianId", deleteProjectTechnician);
router.get("/:projectId/reviews", getProjectReviews);
router.post("/:projectId/reviews", createProjectReview);

export default router;
