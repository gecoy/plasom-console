import { Router } from "express";
import {
  getProjectLineChannels,
  getProjectLineConversationById,
  getProjectLineConversationMessages,
  getProjectLineConversations,
} from "../controllers/lineChat.controller";
import { authRequired } from "../middleware/auth";

const router = Router({ mergeParams: true });

router.use(authRequired);

router.get("/channels", getProjectLineChannels);
router.get("/conversations", getProjectLineConversations);
router.get("/conversations/:conversationId", getProjectLineConversationById);
router.get("/conversations/:conversationId/messages", getProjectLineConversationMessages);

export default router;
