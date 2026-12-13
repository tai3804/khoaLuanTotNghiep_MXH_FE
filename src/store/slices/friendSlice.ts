import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { clearAuth } from './authSlice';

export interface FriendRequestEntry {
  id: string; // id của lời mời
  requesterId: string;
  name?: string;
  avatar?: string;
}

interface FriendState {
  pendingRequests: FriendRequestEntry[]; // lời mời đang chờ mình xác nhận
  friendIds: string[]; // userId của bạn bè, chữ thường
  loaded: boolean;
  syncing: boolean; // đang tải lại: chưa kết luận được lời mời nào đã hết hiệu lực
}

const initialState: FriendState = { pendingRequests: [], friendIds: [], loaded: false, syncing: false };

const lower = (id: string) => String(id).toLowerCase();

// Nơi gọi có thể đưa id lời mời hoặc id người gửi
const matches = (r: FriendRequestEntry, id: string) => lower(r.id) === lower(id) || lower(r.requesterId) === lower(id);

const friendSlice = createSlice({
  name: 'friend',
  initialState,
  reducers: {
    friendshipLoading: (state) => {
      state.syncing = true;
    },
    friendshipLoaded: (state, action: PayloadAction<{ pendingRequests: FriendRequestEntry[]; friendIds: string[] }>) => {
      state.pendingRequests = action.payload.pendingRequests;
      state.friendIds = action.payload.friendIds.map(lower);
      state.loaded = true;
      state.syncing = false;
    },
    requestAccepted: (state, action: PayloadAction<string>) => {
      const request = state.pendingRequests.find((r) => matches(r, action.payload));
      state.friendIds.push(lower(request ? request.requesterId : action.payload));
      state.pendingRequests = state.pendingRequests.filter((r) => !matches(r, action.payload));
    },
    requestRejected: (state, action: PayloadAction<string>) => {
      state.pendingRequests = state.pendingRequests.filter((r) => !matches(r, action.payload));
    },
    friendRemoved: (state, action: PayloadAction<string>) => {
      state.friendIds = state.friendIds.filter((id) => id !== lower(action.payload));
    },
  },
  extraReducers: (builder) => {
    builder.addCase(clearAuth, () => initialState);
  },
});

export const { friendshipLoading, friendshipLoaded, requestAccepted, requestRejected, friendRemoved } = friendSlice.actions;
export default friendSlice.reducer;
