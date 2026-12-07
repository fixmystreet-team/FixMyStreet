const discussionService = require('./discussion.service');

class DiscussionController {
  async getTimeline(req, res, next) {
    try {
      const result = await discussionService.getReportTimeline(req.params.id, req.user, req.query);
      res.status(200).json({
        success: true,
        count: result.timeline.length,
        pagination: result.pagination,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async listComments(req, res, next) {
    try {
      const result = await discussionService.listComments(req.params.id, req.user, req.query);
      res.status(200).json({
        success: true,
        count: result.comments.length,
        pagination: result.pagination,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async createComment(req, res, next) {
    try {
      const comment = await discussionService.createComment(req.params.id, req.body, req.user);
      res.status(201).json({
        success: true,
        message: 'Comment added successfully',
        data: { comment }
      });
    } catch (error) {
      next(error);
    }
  }

  async updateComment(req, res, next) {
    try {
      const comment = await discussionService.updateComment(
        req.params.id,
        req.params.commentId,
        req.body,
        req.user
      );
      res.status(200).json({
        success: true,
        message: 'Comment updated successfully',
        data: { comment }
      });
    } catch (error) {
      next(error);
    }
  }

  async deleteComment(req, res, next) {
    try {
      const result = await discussionService.deleteComment(
        req.params.id,
        req.params.commentId,
        req.user
      );
      res.status(200).json({
        success: true,
        message: 'Comment deleted successfully',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async listEvidence(req, res, next) {
    try {
      const result = await discussionService.listEvidence(req.params.id, req.user, req.query);
      res.status(200).json({
        success: true,
        count: result.evidence.length,
        pagination: result.pagination,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async uploadEvidence(req, res, next) {
    try {
      const evidence = await discussionService.uploadEvidence(
        req.params.id,
        req.body,
        req.file,
        req.user
      );
      res.status(201).json({
        success: true,
        message: 'Resolution evidence uploaded successfully',
        data: { evidence }
      });
    } catch (error) {
      next(error);
    }
  }

  async deleteEvidence(req, res, next) {
    try {
      const result = await discussionService.deleteEvidence(
        req.params.id,
        req.params.evidenceId,
        req.user
      );
      res.status(200).json({
        success: true,
        message: 'Resolution evidence deleted successfully',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new DiscussionController();
