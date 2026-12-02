package com.cursorpoc.backend.technical;

import com.cursorpoc.backend.domain.ServiceCategory;
import com.cursorpoc.backend.domain.TechnicalSettings;
import com.cursorpoc.backend.domain.enums.ServiceKind;
import com.cursorpoc.backend.repository.ServiceCategoryRepository;
import com.cursorpoc.backend.repository.TechnicalSettingsRepository;
import java.util.Arrays;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-FTE-01 criterios 1, 2 y 8: Configuración → Catálogo — which template each category of services
 * uses (none = no technical record is asked), the template proposed from the category's name, and
 * the salon's switch «Avisar si falta el registro técnico antes de cobrar».
 */
@Service
public class TechnicalTemplateService {

  /** A category of services with its template and the one the screen proposes. */
  public record CategoryItem(
      long id, String name, boolean active, String template, String suggestion) {}

  public record View(
      List<CategoryItem> categories, List<String> availableTemplates, boolean warnBeforeCharge) {}

  public record Assignment(Long categoryId, String template) {}

  /** {@code assignments} may be empty and {@code warnBeforeCharge} {@code null} (left as it is). */
  public record Update(List<Assignment> assignments, Boolean warnBeforeCharge) {}

  private final ServiceCategoryRepository categories;
  private final TechnicalSettingsRepository settings;

  public TechnicalTemplateService(
      ServiceCategoryRepository categories, TechnicalSettingsRepository settings) {
    this.categories = categories;
    this.settings = settings;
  }

  @Transactional(readOnly = true)
  public View view(long tenantId) {
    List<CategoryItem> items =
        categories.findByTenant_IdAndKindOrderByNameAsc(tenantId, ServiceKind.SERVICE).stream()
            .map(
                c -> {
                  TechnicalTemplate suggestion = TechnicalTemplate.suggestionFor(c.getName());
                  return new CategoryItem(
                      c.getId(),
                      c.getName(),
                      c.isActive(),
                      c.getTechnicalTemplate(),
                      c.getTechnicalTemplate() == null && suggestion != null
                          ? suggestion.name()
                          : null);
                })
            .toList();
    List<String> available =
        Arrays.stream(TechnicalTemplate.values())
            .filter(TechnicalTemplate::isAvailable)
            .map(Enum::name)
            .toList();
    boolean warn =
        settings.findById(tenantId).map(TechnicalSettings::isWarnBeforeCharge).orElse(false);
    return new View(items, available, warn);
  }

  @Transactional
  public View update(long tenantId, Update request) {
    if (request != null && request.assignments() != null) {
      for (Assignment a : request.assignments()) {
        ServiceCategory category =
            a.categoryId() == null
                ? null
                : categories.findByIdAndTenant_Id(a.categoryId(), tenantId).orElse(null);
        if (category == null) {
          throw new ResponseStatusException(HttpStatus.NOT_FOUND, "CATEGORY_NOT_FOUND");
        }
        if (category.getKind() != ServiceKind.SERVICE) {
          throw new ResponseStatusException(
              HttpStatus.BAD_REQUEST, "TECHNICAL_TEMPLATE_CATEGORY_KIND");
        }
        if (a.template() == null || a.template().isBlank()) {
          category.setTechnicalTemplate(null);
          continue;
        }
        TechnicalTemplate template =
            TechnicalTemplate.parse(a.template())
                .orElseThrow(
                    () ->
                        new ResponseStatusException(
                            HttpStatus.BAD_REQUEST, "TECHNICAL_TEMPLATE_INVALID"));
        if (!template.isAvailable()) {
          throw new ResponseStatusException(
              HttpStatus.BAD_REQUEST, "TECHNICAL_TEMPLATE_NOT_AVAILABLE");
        }
        category.setTechnicalTemplate(template.name());
      }
    }
    if (request != null && request.warnBeforeCharge() != null) {
      TechnicalSettings s =
          settings.findById(tenantId).orElseGet(() -> new TechnicalSettings(tenantId));
      s.setWarnBeforeCharge(request.warnBeforeCharge());
      settings.save(s);
    }
    return view(tenantId);
  }
}
