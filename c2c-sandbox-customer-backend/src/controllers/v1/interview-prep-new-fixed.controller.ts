import { Request, Response, NextFunction } from "express";
import { InterviewPrepNewFixedService } from "../../services/interview-prep-new-fixed.service";
import ErrorHandler from "../../utils/errorHandler";
import { loggers } from "winston";

export const createInterviewPrep = async (req: Request, res: Response, next: NextFunction) => {
  try {

    const userId = req.user?.id;
    const { jobLink, cvId, content } = req.body;
    loggers.get("interview-prep").info(`[createInterviewPrep] Request from user ${userId} with jobLink ${jobLink}`);

    if (!userId) {
      throw new ErrorHandler("User not authenticated", 401);
    }

    if (!cvId) {
      throw new ErrorHandler("CV ID is required", 400);
    }

    const interviewPrepService = new InterviewPrepNewFixedService();
    const interviewPrep = await interviewPrepService.createInterviewPrep(
      userId,
      jobLink || "",
      cvId,
      content
    );

    res.status(200).json({
      success: true,
      message: "Interview preparation data created successfully",
      data: interviewPrep,
    });
  } catch (error) {
    next(error);
  }
};

export const getInterviewPrep = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const interviewPrepService = new InterviewPrepNewFixedService();

    const data = await interviewPrepService.getInterviewPrepData(
      req.user.id
    );

    res.status(200).json({
      success: true,
      message: "Interview preparation data retrieved successfully",
      data,
    });
  } catch (error) {
    next(error);
  }
};

export const updateInterviewPrep = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { q } = req.query;
    const interviewPrepService = new InterviewPrepNewFixedService();

    if (q === "updateQuestionAndAnswers") {
      const { id, interview } = req.body;

      if (!id || !interview?.length) {
        throw new ErrorHandler("Invalid payload", 400);
      }

      const [updated] = await interviewPrepService.updateInterviewPrep(
        req.user.id,
        q as string,
        { id, interview }
      );

      res.status(200).json({
        success: true,
        message: "Interview preparation data updated successfully",
        data: updated,
      });
    } else if (q === "emailToClient") {
      const { userId, questions } = req.body;

      if (!userId || !questions?.length) {
        throw new ErrorHandler("Invalid payload", 400);
      }

      await interviewPrepService.updateInterviewPrep(
        req.user.id,
        q as string,
        { userId, questions, payload: req.body }
      );

      res.status(200).json({
        success: true,
        message: "Email sent to client successfully",
      });
    } else {
      throw new ErrorHandler("Invalid request", 400);
    }
  } catch (error) {
    next(error);
  }
};

export const deleteInterviewPrep = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.query;
    const interviewPrepService = new InterviewPrepNewFixedService();

    if (!id) {
      throw new ErrorHandler("ID is required", 400);
    }

    await interviewPrepService.deleteInterviewPrep(req.user.id, id as string);

    res.status(200).json({
      success: true,
      message: "Interview preparation data deleted successfully",
    });
  } catch (error) {
    next(error);
  }
};

export const getInterviewPrepCount = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { dataCount, period } = req.query;
    const interviewPrepService = new InterviewPrepNewFixedService();

    if (dataCount !== "true") {
      throw new ErrorHandler("Invalid request", 400);
    }

    const count = await interviewPrepService.getInterviewPrepCount(
      req.user.id,
      dataCount as string,
      period as string
    );

    res.status(200).json({
      success: true,
      message: "Interview preparation count retrieved successfully",
      data: count,
    });
  } catch (error) {
    next(error);
  }
};

export const getAllUsers = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const interviewPrepService = new InterviewPrepNewFixedService();

    const users = await interviewPrepService.getAllUsers(req.user.id);

    res.status(200).json({
      success: true,
      message: "All users retrieved successfully",
      data: users,
    });
  } catch (error) {
    next(error);
  }
};