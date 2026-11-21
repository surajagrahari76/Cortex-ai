import express from "express"
import { deductCredits, getUserCredits, login, logOut, updateUserPayment } from "../controllers/auth.controller.js"
import internalAuth from "../../../shared/internalAuth.js"

const router = express.Router()

router.post("/login", login)
router.get("/logout", logOut)
router.get("/user-credits/:userId", internalAuth, getUserCredits)
router.post("/update-plan", internalAuth, updateUserPayment)
router.post("/deduct-credits", internalAuth, deductCredits)

export default router