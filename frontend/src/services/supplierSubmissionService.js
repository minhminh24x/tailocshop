// File: frontend/src/services/supplierSubmissionService.js
import apiClient from './apiClient';

const extractError = (error) => {
  return error.response?.data || { message: error.message || 'Lỗi kết nối máy chủ' };
};

export const getSubmissions = async (status = '') => {
  try {
    const params = status ? { status } : {};
    const { data } = await apiClient.get('/supplier-submissions', { params });
    return data;
  } catch (error) {
    throw extractError(error);
  }
};

export const getSubmissionById = async (id) => {
  try {
    const { data } = await apiClient.get(`/supplier-submissions/${id}`);
    return data;
  } catch (error) {
    throw extractError(error);
  }
};

export const approveSubmission = async (id, approvalData) => {
  try {
    const { data } = await apiClient.put(`/supplier-submissions/${id}/approve`, approvalData);
    return data;
  } catch (error) {
    throw extractError(error);
  }
};

export const rejectSubmission = async (id, rejectData) => {
  try {
    const { data } = await apiClient.put(`/supplier-submissions/${id}/reject`, rejectData);
    return data;
  } catch (error) {
    throw extractError(error);
  }
};
