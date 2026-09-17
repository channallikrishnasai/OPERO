import { registerTool } from '../registry';
import { ordersSearchTool } from './orders.search';
import { ordersGetTool } from './orders.get';
import { ordersUpdateTool } from './orders.update';
import { ordersReassignTool } from './orders.reassign';
import { inventorySearchTool } from './inventory.search';
import { inventoryReserveTool } from './inventory.reserve';
import { machinesGetTool } from './machines.get';
import { machinesListTool } from './machines.list';
import { incidentsSearchTool } from './incidents.search';
import { incidentsGetTool } from './incidents.get';
import { tasksSearchTool } from './tasks.search';
import { tasksCreateTool } from './tasks.create';
import { tasksUpdateTool } from './tasks.update';
import { browserOpenTool } from './browser.open';
import { browserNavigateTool } from './browser.navigate';
import { browserGetPageTool } from './browser.get_page';
import { browserClickTool } from './browser.click';
import { browserTypeTool } from './browser.type';
import { browserPressTool } from './browser.press';
import { browserScrollTool } from './browser.scroll';
import { browserBackTool } from './browser.back';
import { browserScreenshotTool } from './browser.screenshot';
import { browserExtractTool } from './browser.extract';
import { browserListTabsTool } from './browser.list_tabs';
import { browserNewTabTool } from './browser.new_tab';
import { browserSwitchTabTool } from './browser.switch_tab';
import { browserCloseTabTool } from './browser.close_tab';
import { computerOpenApplicationTool } from './computer.open_application';
import { desktopGetStateTool } from './desktop.get_state';
import { desktopClickTool } from './desktop.click';
import { desktopTypeTextTool } from './desktop.type_text';
import { desktopLaunchAppTool } from './desktop.launch_app';
import { desktopKeyboardShortcutTool } from './desktop.keyboard_shortcut';
import { desktopClipboardReadTool } from './desktop.clipboard_read';
import { desktopClipboardWriteTool } from './desktop.clipboard_write';
import { desktopScrollTool } from './desktop.scroll';
import { desktopRightClickTool } from './desktop.right_click';
import { desktopDoubleClickTool } from './desktop.double_click';
import { desktopWindowManageTool } from './desktop.window_manage';
import { desktopScreenshotTool } from './desktop.screenshot';
import { desktopScreenFindTool } from './desktop.screen_find';
import { terminalExecuteTool } from './terminal.execute';
import { whatsappAutoAnswerTool } from './whatsapp.auto_answer';

export function registerAllTools(): void {
  registerTool(ordersSearchTool);
  registerTool(ordersGetTool);
  registerTool(ordersUpdateTool);
  registerTool(ordersReassignTool);
  registerTool(inventorySearchTool);
  registerTool(inventoryReserveTool);
  registerTool(machinesGetTool);
  registerTool(machinesListTool);
  registerTool(incidentsSearchTool);
  registerTool(incidentsGetTool);
  registerTool(tasksSearchTool);
  registerTool(tasksCreateTool);
  registerTool(tasksUpdateTool);
  registerTool(browserOpenTool);
  registerTool(browserNavigateTool);
  registerTool(browserGetPageTool);
  registerTool(browserClickTool);
  registerTool(browserTypeTool);
  registerTool(browserPressTool);
  registerTool(browserScrollTool);
  registerTool(browserBackTool);
  registerTool(browserScreenshotTool);
  registerTool(browserExtractTool);
  registerTool(browserListTabsTool);
  registerTool(browserNewTabTool);
  registerTool(browserSwitchTabTool);
  registerTool(browserCloseTabTool);
  registerTool(computerOpenApplicationTool);
  registerTool(desktopGetStateTool);
  registerTool(desktopClickTool);
  registerTool(desktopTypeTextTool);
  registerTool(desktopLaunchAppTool);
  registerTool(desktopKeyboardShortcutTool);
  registerTool(desktopClipboardReadTool);
  registerTool(desktopClipboardWriteTool);
  registerTool(desktopScrollTool);
  registerTool(desktopRightClickTool);
  registerTool(desktopDoubleClickTool);
  registerTool(desktopWindowManageTool);
  registerTool(desktopScreenshotTool);
  registerTool(desktopScreenFindTool);
  registerTool(terminalExecuteTool);
  registerTool(whatsappAutoAnswerTool);
}

export {
  ordersSearchTool,
  ordersGetTool,
  ordersUpdateTool,
  ordersReassignTool,
  inventorySearchTool,
  inventoryReserveTool,
  machinesGetTool,
  machinesListTool,
  incidentsSearchTool,
  incidentsGetTool,
  tasksSearchTool,
  tasksCreateTool,
  tasksUpdateTool,
  browserOpenTool,
  browserNavigateTool,
  browserGetPageTool,
  browserClickTool,
  browserTypeTool,
  browserPressTool,
  browserScrollTool,
  browserBackTool,
  browserScreenshotTool,
  browserExtractTool,
  browserListTabsTool,
  browserNewTabTool,
  browserSwitchTabTool,
  browserCloseTabTool,
  computerOpenApplicationTool,
  desktopGetStateTool,
  desktopClickTool,
  desktopTypeTextTool,
  desktopLaunchAppTool,
  desktopKeyboardShortcutTool,
  desktopClipboardReadTool,
  desktopClipboardWriteTool,
  desktopScrollTool,
  desktopRightClickTool,
  desktopDoubleClickTool,
  desktopWindowManageTool,
  desktopScreenshotTool,
  desktopScreenFindTool,
  terminalExecuteTool,
  whatsappAutoAnswerTool,
};

export { getToolNames } from '../registry';
