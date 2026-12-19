import React, { useState } from 'react';
import {
  Box, Drawer, AppBar, Toolbar, Typography, List, ListItemButton,
  ListItemIcon, ListItemText, IconButton, Chip, useTheme,
} from '@mui/material';
import {
  Article, MonitorHeart, Menu, ShowChart,
} from '@mui/icons-material';
import { useLocation, useNavigate } from 'react-router-dom';
import { useDrsSnapshot, useSystemHealth } from '../../hooks/useQueries';
import { useSystemStore } from '../../stores/systemStore';

const DRAWER_WIDTH = 240;

const navItems = [
  { label: 'Daily SHORT', path: '/', icon: <ShowChart /> },
  { label: 'Logs', path: '/logs', icon: <Article /> },
  { label: 'System Health', path: '/health', icon: <MonitorHeart /> },
];

interface LayoutProps {
  children: React.ReactNode;
}

export function Layout({ children }: LayoutProps): React.ReactElement {
  const theme = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { data: health } = useSystemHealth();
  const { data: drs } = useDrsSnapshot();
  const dashWs = useSystemStore((s) => s.dashboardWsConnected);

  const isSelected = (path: string): boolean => {
    if (path === '/') return location.pathname === '/';
    return location.pathname === path || location.pathname.startsWith(`${path}/`);
  };

  const drawer = (
    <Box>
      <Toolbar>
        <Typography variant="h6" fontWeight={800} color="primary" sx={{ lineHeight: 1.15 }}>
          Daily SHORT
        </Typography>
      </Toolbar>
      <List dense>
        {navItems.map((item) => (
          <ListItemButton
            key={item.path}
            selected={isSelected(item.path)}
            onClick={() => { void navigate(item.path); setMobileOpen(false); }}
          >
            <ListItemIcon sx={{ minWidth: 36, color: isSelected(item.path) ? 'primary.main' : 'inherit' }}>
              {item.icon}
            </ListItemIcon>
            <ListItemText primary={item.label} />
          </ListItemButton>
        ))}
      </List>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default' }}>
      <AppBar
        position="fixed"
        elevation={0}
        sx={{
          zIndex: theme.zIndex.drawer + 1,
          bgcolor: 'rgba(15, 22, 34, 0.92)',
          color: 'text.primary',
          borderBottom: '1px solid rgba(120, 160, 200, 0.16)',
          backdropFilter: 'blur(10px)',
        }}
      >
        <Toolbar>
          <IconButton edge="start" onClick={() => setMobileOpen(!mobileOpen)} sx={{ mr: 2, display: { sm: 'none' } }}>
            <Menu />
          </IconButton>
          <Typography variant="h6" fontWeight={800} sx={{ flexGrow: 1 }}>
            Daily Resistance SHORT
          </Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, justifyContent: 'flex-end' }}>
            {drs?.tradingMode != null && (
              <Chip
                label={drs.tradingMode}
                size="small"
                color={drs.tradingMode === 'LIVE' ? 'error' : 'info'}
                sx={{ height: 28 }}
              />
            )}
            <Chip
              label={health?.status ?? '…'}
              color={health?.status === 'healthy' ? 'success' : health?.status === 'degraded' ? 'warning' : 'error'}
              size="small"
              sx={{ height: 28 }}
            />
            <Chip
              label={health?.binanceWs ? 'Binance' : 'Bn Down'}
              color={health?.binanceWs ? 'success' : 'error'}
              size="small"
              variant="outlined"
              sx={{ height: 28, display: { xs: 'none', sm: 'inline-flex' } }}
            />
            <Chip
              label={dashWs ? 'Live' : 'Poll'}
              color={dashWs ? 'success' : 'warning'}
              size="small"
              variant="outlined"
              sx={{ height: 28 }}
            />
          </Box>
        </Toolbar>
      </AppBar>

      <Box component="nav" sx={{ width: { sm: DRAWER_WIDTH }, flexShrink: { sm: 0 } }}>
        <Drawer
          variant="temporary"
          open={mobileOpen}
          onClose={() => setMobileOpen(false)}
          ModalProps={{ keepMounted: true }}
          sx={{ display: { xs: 'block', sm: 'none' }, '& .MuiDrawer-paper': { width: DRAWER_WIDTH } }}
        >
          {drawer}
        </Drawer>
        <Drawer
          variant="permanent"
          sx={{ display: { xs: 'none', sm: 'block' }, '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box' } }}
          open
        >
          {drawer}
        </Drawer>
      </Box>

      <Box
        component="main"
        sx={{
          flexGrow: 1,
          p: { xs: 1.5, sm: 3 },
          width: { sm: `calc(100% - ${DRAWER_WIDTH}px)` },
          mt: 8,
          overflowX: 'hidden',
        }}
      >
        {children}
      </Box>
    </Box>
  );
}
