import { Router, type IRouter } from "express";
import healthRouter from "./health";
import emailRouter from "./email";
import contactsRouter from "./contacts";

const router: IRouter = Router();

router.use(healthRouter);
router.use(emailRouter);
router.use(contactsRouter);

export default router;
