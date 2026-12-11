import { Router } from "express";
import { receiveLineWebhook } from "../controllers/line.controller";

const router = Router();

// This router is mounted with express.raw() before the global JSON parser.
router.post("/:channelId", receiveLineWebhook);

export default router;
